//! The [`PushStore`] on D1, and the cron's entry points: [`send_jobs`], [`prune_log`],
//! [`logged_since`].

use std::collections::HashSet;

use kit_api::AppError;
use kit_api::time::utc_iso_from_ms;
use serde::Deserialize;
use serde::de::DeserializeOwned;
use worker::wasm_bindgen::JsValue;
use worker::{D1Database, Date, Env};

use crate::fetch::{FetchTransport, crypto_random};
use crate::job::PushJob;
use crate::send::{JobReport, Now, PushStore, Subscription, send_all};
use crate::sql;
use crate::vapid::Vapid;

/// `push_log` rows older than this are pruned by default.
pub const LOG_RETENTION_DAYS: i64 = 30;

const DAY_MS: i64 = 24 * 60 * 60 * 1000;

fn s(v: &str) -> JsValue {
    JsValue::from_str(v)
}

async fn all<T: DeserializeOwned>(
    db: &D1Database,
    sql: &str,
    args: &[JsValue],
) -> Result<Vec<T>, AppError> {
    Ok(db.prepare(sql).bind(args)?.all().await?.results()?)
}

async fn first<T: DeserializeOwned>(
    db: &D1Database,
    sql: &str,
    args: &[JsValue],
) -> Result<Option<T>, AppError> {
    Ok(db.prepare(sql).bind(args)?.first(None).await?)
}

async fn run(db: &D1Database, sql: &str, args: &[JsValue]) -> Result<(), AppError> {
    db.prepare(sql).bind(args)?.run().await?;
    Ok(())
}

/// `push_subscriptions` and `push_log` on a D1 database.
pub struct D1Store<'a> {
    db: &'a D1Database,
}

impl<'a> D1Store<'a> {
    pub fn new(db: &'a D1Database) -> Self {
        Self { db }
    }
}

impl PushStore for D1Store<'_> {
    async fn subscriptions(&self) -> Result<Vec<Subscription>, AppError> {
        all(self.db, sql::SELECT_SUBSCRIPTIONS, &[]).await
    }

    async fn claim(&self, kind: &str, reference: &str, sent_at: &str) -> Result<bool, AppError> {
        #[derive(Deserialize)]
        struct Claimed {}
        let args = [s(kind), s(reference), s(sent_at)];
        Ok(first::<Claimed>(self.db, sql::CLAIM, &args)
            .await?
            .is_some())
    }

    async fn release(&self, kind: &str, reference: &str) -> Result<(), AppError> {
        run(self.db, sql::RELEASE, &[s(kind), s(reference)]).await
    }

    async fn delivered(&self, subscription_id: &str) -> Result<(), AppError> {
        run(self.db, sql::CLEAR_ERROR, &[s(subscription_id)]).await
    }

    async fn failed(&self, subscription_id: &str, error: &str) -> Result<(), AppError> {
        run(self.db, sql::SET_ERROR, &[s(error), s(subscription_id)]).await
    }

    async fn gone(&self, subscription_id: &str) -> Result<(), AppError> {
        run(self.db, sql::DELETE_SUBSCRIPTION, &[s(subscription_id)]).await
    }
}

/// Unix milliseconds of the runtime clock.
fn now_ms() -> i64 {
    i64::try_from(Date::now().as_millis()).unwrap_or(i64::MAX)
}

/// The cron's send: each job to its audience, once (`push_log`), with `fetch` and
/// `crypto.getRandomValues`. Without jobs, subscriptions or VAPID config (logged) it sends nothing.
///
/// ```ignore
/// let jobs: Vec<PushJob> = my_app::due_jobs(&db, now).await?;
/// kit_push::send_jobs(&env, &db, &jobs).await?;
/// ```
pub async fn send_jobs(
    env: &Env,
    db: &D1Database,
    jobs: &[PushJob],
) -> Result<Vec<JobReport>, AppError> {
    if jobs.is_empty() {
        return Ok(Vec::new());
    }
    let Some(vapid) = Vapid::from_env(env) else {
        return Ok(Vec::new());
    };
    let now = Now::from_ms(now_ms()).ok_or_else(|| AppError::internal("clock out of range"))?;
    let mut random = crypto_random;
    send_all(
        &D1Store::new(db),
        &FetchTransport,
        &vapid,
        jobs,
        &now,
        &mut random,
    )
    .await
}

/// Deletes `push_log` rows older than `retention_days` (e.g. [`LOG_RETENTION_DAYS`]). Call it from
/// the cron; jobs whose `ref` repeats after that would go out again.
pub async fn prune_log(db: &D1Database, retention_days: i64) -> Result<(), AppError> {
    let before = now_ms()
        .checked_sub(retention_days.saturating_mul(DAY_MS))
        .and_then(utc_iso_from_ms)
        .ok_or_else(|| AppError::internal("clock out of range"))?;
    run(db, sql::PRUNE_LOG, &[s(&before)]).await
}

/// The `(kind, ref)` claimed since `since_utc` (UTC ISO-8601): what the app may skip when it
/// builds its jobs. Optional: the claim already makes a repeated job a no-op.
pub async fn logged_since(
    db: &D1Database,
    since_utc: &str,
) -> Result<HashSet<(String, String)>, AppError> {
    #[derive(Deserialize)]
    struct LogRow {
        kind: String,
        #[serde(rename = "ref")]
        reference: String,
    }
    Ok(all::<LogRow>(db, sql::SELECT_LOGGED_SINCE, &[s(since_utc)])
        .await?
        .into_iter()
        .map(|r| (r.kind, r.reference))
        .collect())
}
