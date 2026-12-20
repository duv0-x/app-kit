//! The subscription routes. The app wires them in its router behind its auth, which gives the
//! user's email:
//!
//! ```ignore
//! .get_async("/api/push/vapid-public-key", |_req, ctx| async move {
//!     finish(kit_push::routes::vapid_public_key(&ctx.env).await)
//! })
//! .post_async("/api/push/subscriptions", |mut req, ctx| async move {
//!     let db = ctx.env.d1("DB")?;
//!     finish(kit_push::routes::subscribe(&mut req, &db, &ctx.data.email).await)
//! })
//! .delete_async("/api/push/subscriptions", |mut req, ctx| async move {
//!     let db = ctx.env.d1("DB")?;
//!     finish(kit_push::routes::unsubscribe(&mut req, &db).await)
//! })
//! ```

use kit_api::{AppError, AppResult, Clock, new_id};
use serde::de::DeserializeOwned;
use worker::wasm_bindgen::JsValue;
use worker::{D1Database, Env, Request, Response};

use crate::dto::{PushSubscriptionInput, PushUnsubscribe, VapidPublicKey};
use crate::sql;
use crate::vapid::{Vapid, env_str};

async fn body<T: DeserializeOwned>(req: &mut Request) -> Result<T, AppError> {
    req.json()
        .await
        .map_err(|e| AppError::bad_request(format!("invalid JSON body: {e}")))
}

/// `GET /api/push/vapid-public-key`. The public key the browser subscribes with must be the
/// private key's: a mismatch would make every push fail with 403 at the push service. 503 when
/// VAPID is not configured.
pub async fn vapid_public_key(env: &Env) -> AppResult {
    let Some(vapid) = Vapid::from_env(env) else {
        return Err(AppError::status(503, "push not configured"));
    };
    let key = env_str(env, "VAPID_PUBLIC_KEY").trim().to_string();
    if key != vapid.public_key_b64() {
        return Err(AppError::internal(
            "VAPID_PUBLIC_KEY does not match VAPID_PRIVATE_KEY",
        ));
    }
    Ok(Response::from_json(&VapidPublicKey { key })?)
}

/// `POST /api/push/subscriptions` (204). Upsert by `endpoint`: a resubscribed device replaces its
/// keys and owner and clears `last_error`.
pub async fn subscribe(req: &mut Request, db: &D1Database, email: &str) -> AppResult {
    let sub = body::<PushSubscriptionInput>(req)
        .await?
        .validate()
        .map_err(AppError::bad_request)?;
    let email = email.trim().to_lowercase();
    let args = [
        JsValue::from_str(&new_id()?),
        JsValue::from_str(&email),
        JsValue::from_str(&sub.endpoint),
        JsValue::from_str(&sub.keys.p256dh),
        JsValue::from_str(&sub.keys.auth),
        JsValue::from_str(&Clock::now()?.utc_iso),
    ];
    db.prepare(sql::UPSERT_SUBSCRIPTION)
        .bind(&args)?
        .run()
        .await?;
    Ok(Response::empty()?.with_status(204))
}

/// `DELETE /api/push/subscriptions` (204). Idempotent: an unknown endpoint is also 204.
pub async fn unsubscribe(req: &mut Request, db: &D1Database) -> AppResult {
    let input: PushUnsubscribe = body(req).await?;
    let endpoint = input.endpoint.trim();
    if endpoint.is_empty() {
        return Err(AppError::bad_request("endpoint: required"));
    }
    db.prepare(sql::DELETE_SUBSCRIPTION_BY_ENDPOINT)
        .bind(&[JsValue::from_str(endpoint)])?
        .run()
        .await?;
    Ok(Response::empty()?.with_status(204))
}
