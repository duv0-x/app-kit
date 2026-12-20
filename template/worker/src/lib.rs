//! __APP_NAME__ Worker: serves `/api/*` (the SPA is served by Workers static assets) and runs the
//! cron. No `unwrap()` outside tests: a panic in Wasm takes down the isolate.

pub mod jobs;

use kit_api::{AppError, Clock, finish};
use worker::{
    Context, Env, Request, Response, Result, RouteContext, Router, ScheduleContext, ScheduledEvent,
    console_error, event,
};

#[event(start)]
fn start() {
    console_error_panic_hook::set_once();
}

/// What every `/api/*` handler receives.
pub struct Session {
    /// Authenticated by Access (JWT + `ALLOWED_EMAILS`) and lowercased: the author of every write.
    pub email: String,
}

#[event(fetch)]
async fn fetch(req: Request, env: Env, _ctx: Context) -> Result<Response> {
    // Only `/api/*` reaches the Worker (`run_worker_first`); all of it is behind Access.
    let email = match kit_access::authenticate(&req, &env).await {
        Ok(email) => email,
        Err(e) => return e.into_response(),
    };
    Router::with_data(Session { email })
        .get("/api/me", |_, ctx| {
            Response::from_json(&kit_access::Me {
                email: ctx.data.email.clone(),
            })
        })
        .get_async("/api/push/vapid-public-key", |_, ctx| async move {
            finish(kit_push::routes::vapid_public_key(&ctx.env).await)
        })
        .post_async("/api/push/subscriptions", |mut req, ctx| async move {
            let db = ctx.env.d1("DB")?;
            finish(kit_push::routes::subscribe(&mut req, &db, &ctx.data.email).await)
        })
        .delete_async("/api/push/subscriptions", |mut req, ctx| async move {
            let db = ctx.env.d1("DB")?;
            finish(kit_push::routes::unsubscribe(&mut req, &db).await)
        })
        .or_else_any_method("/api/*rest", |_, _: RouteContext<Session>| {
            AppError::not_found("route").into_response()
        })
        .run(req, env)
        .await
}

/// Cron `* * * * *` (wrangler.jsonc): the app's pushes, once each (`push_log`).
#[event(scheduled)]
async fn scheduled(event: ScheduledEvent, env: Env, _ctx: ScheduleContext) {
    // `schedule()` is the minute the trigger was due, in Unix ms.
    if let Err(e) = cron(&env, event.schedule() as i64).await {
        console_error!("cron: {e}");
    }
}

async fn cron(env: &Env, scheduled_ms: i64) -> std::result::Result<(), AppError> {
    let clock = Clock::from_ms(scheduled_ms).ok_or_else(|| AppError::internal("bad schedule"))?;
    let db = env.d1("DB")?;
    kit_push::prune_log(&db, kit_push::LOG_RETENTION_DAYS).await?;
    let jobs = jobs::due(&clock);
    kit_push::send_jobs(env, &db, &jobs).await?;
    Ok(())
}
