//! Web Push runtime for a `workers-rs` app on D1: the subscription routes, the `push_log` claim
//! that makes each push go out once, delivery to every subscription of the audience, cleanup of
//! subscriptions the push service reports gone (404/410), and release of the claim so the next
//! cron minute retries when nobody got the push.
//!
//! The app only builds [`PushJob`]s in its cron and hands them to [`send_jobs`]. The crypto is
//! `kit-webpush`.
//!
//! Config of the Worker: `VAPID_PUBLIC_KEY` (var), `VAPID_PRIVATE_KEY` (secret),
//! `VAPID_SUBJECT` (var). Tables: [`MIGRATION`].
//!
//! Layers, from pure to runtime: [`dto`] and [`job`] (pure), [`sql`], [`send`] (generic over
//! [`PushStore`] and [`PushTransport`], tested natively), and [`d1`], [`fetch`], [`routes`].

pub mod d1;
pub mod dto;
pub mod fetch;
pub mod job;
mod log;
pub mod routes;
pub mod send;
pub mod sql;
pub mod vapid;

pub use d1::{D1Store, LOG_RETENTION_DAYS, logged_since, prune_log, send_jobs};
pub use dto::{PushKeys, PushMessage, PushSubscriptionInput, PushUnsubscribe, VapidPublicKey};
pub use fetch::{FetchTransport, crypto_random};
pub use job::{Audience, PushJob, Urgency, recipients, should_release};
pub use send::{
    JobReport, Now, PushRequest, PushStore, PushTransport, Subscription, build_request, send_all,
    send_job,
};
pub use sql::MIGRATION;
pub use vapid::Vapid;
