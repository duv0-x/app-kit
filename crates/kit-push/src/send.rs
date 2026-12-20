//! Sending a job: claim it in `push_log` (at most once, even with overlapping cron runs), encrypt
//! and POST it to each recipient, keep the subscriptions' bookkeeping, and release the claim when
//! nobody got it so the next cron minute retries.
//!
//! Generic over where the data lives ([`PushStore`]: D1 in a Worker, SQLite in the tests) and how
//! requests go out ([`PushTransport`]: `fetch` in a Worker, a fake in the tests). Randomness comes
//! in as a function (`crypto.getRandomValues` in a Worker).

// The futures are not `Send` (D1 and `fetch` are JS objects on a single-threaded isolate), and no
// caller needs them to be: `async fn` in these public traits is intended.
#![allow(async_fn_in_trait)]

use std::collections::HashMap;

use kit_api::AppError;
use kit_api::time::utc_iso_from_ms;
use kit_webpush::{SecretKey, Url};
use serde::Deserialize;

use crate::job::{PushJob, recipients, should_release};
use crate::log;
use crate::vapid::Vapid;

/// `last_error` keeps this much of a push service's answer.
pub const MAX_ERROR_LEN: usize = 300;

/// A row of `push_subscriptions`.
#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
pub struct Subscription {
    pub id: String,
    pub user_email: String,
    pub endpoint: String,
    pub p256dh: String,
    pub auth: String,
}

/// Where subscriptions and claims live.
pub trait PushStore {
    async fn subscriptions(&self) -> Result<Vec<Subscription>, AppError>;
    /// `true` only for the first caller of a `(kind, ref)`.
    async fn claim(&self, kind: &str, reference: &str, sent_at: &str) -> Result<bool, AppError>;
    async fn release(&self, kind: &str, reference: &str) -> Result<(), AppError>;
    /// Delivered: clears `last_error`.
    async fn delivered(&self, subscription_id: &str) -> Result<(), AppError>;
    /// Failed: records `error` in `last_error`.
    async fn failed(&self, subscription_id: &str, error: &str) -> Result<(), AppError>;
    /// 404/410: deletes the subscription.
    async fn gone(&self, subscription_id: &str) -> Result<(), AppError>;
}

/// An encrypted push, ready to POST.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PushRequest {
    pub endpoint: Url,
    pub headers: Vec<(&'static str, String)>,
    pub body: Vec<u8>,
}

/// How a [`PushRequest`] goes out.
pub trait PushTransport {
    /// The HTTP status and (some of) the body of the push service's answer.
    async fn post(&self, request: PushRequest) -> Result<(u16, String), String>;
}

/// The instant of a send: `sent_at` of the claim and `now` of the VAPID JWT.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Now {
    pub utc_iso: String,
    pub secs: i64,
}

impl Now {
    pub fn from_ms(ms: i64) -> Option<Self> {
        Some(Self {
            utc_iso: utc_iso_from_ms(ms)?,
            secs: ms.div_euclid(1000),
        })
    }
}

/// What happened to a job.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct JobReport {
    pub kind: String,
    pub reference: String,
    /// `false`: another run had already claimed it; nothing was sent.
    pub claimed: bool,
    pub delivered: usize,
    pub failed: usize,
    pub gone: usize,
    /// The claim was released: the next run retries.
    pub released: bool,
}

enum Outcome {
    Delivered,
    /// 404/410: the subscription is gone; delete it.
    Gone,
    Failed(String),
}

/// Sends `jobs` to their audiences among the stored subscriptions. Without subscriptions nothing
/// is claimed: a device subscribing a minute later still gets the pushes the app keeps producing.
/// One job failing (e.g. the store while claiming) is logged and does not stop the others.
pub async fn send_all<S: PushStore, T: PushTransport>(
    store: &S,
    transport: &T,
    vapid: &Vapid,
    jobs: &[PushJob],
    now: &Now,
    random: &mut dyn FnMut(&mut [u8]) -> Result<(), String>,
) -> Result<Vec<JobReport>, AppError> {
    if jobs.is_empty() {
        return Ok(Vec::new());
    }
    let subs = store.subscriptions().await?;
    if subs.is_empty() {
        return Ok(Vec::new());
    }
    let mut reports = Vec::with_capacity(jobs.len());
    for job in jobs {
        let to = recipients(&subs, |s| s.user_email.as_str(), &job.audience);
        match send_job(store, transport, vapid, &to, job, now, random).await {
            Ok(r) => reports.push(r),
            Err(e) => log::error(&format!("push {} {}: {e}", job.kind, job.reference)),
        }
    }
    Ok(reports)
}

/// Claims `job` and sends it to `subs` (its recipients). If no device got it and some failure may
/// be transient, or some subscription was gone (deleted: the next run picks other recipients), the
/// claim is released so the next run retries.
pub async fn send_job<S: PushStore, T: PushTransport>(
    store: &S,
    transport: &T,
    vapid: &Vapid,
    subs: &[&Subscription],
    job: &PushJob,
    now: &Now,
    random: &mut dyn FnMut(&mut [u8]) -> Result<(), String>,
) -> Result<JobReport, AppError> {
    let mut report = JobReport {
        kind: job.kind.clone(),
        reference: job.reference.clone(),
        ..JobReport::default()
    };
    if subs.is_empty() {
        return Ok(report);
    }
    // Everything that can fail before delivering happens before the claim.
    let payload = serde_json::to_vec(&job.message)?;
    if payload.len() > kit_webpush::MAX_PLAINTEXT {
        return Err(AppError::internal(format!(
            "push payload over {} bytes",
            kit_webpush::MAX_PLAINTEXT
        )));
    }
    if !store.claim(&job.kind, &job.reference, &now.utc_iso).await? {
        return Ok(report);
    }
    report.claimed = true;

    let mut auth_by_origin: HashMap<String, String> = HashMap::new();
    for sub in subs {
        let outcome = match deliver(
            transport,
            vapid,
            sub,
            &payload,
            job,
            now,
            random,
            &mut auth_by_origin,
        )
        .await
        {
            Ok(o) => o,
            Err(e) => Outcome::Failed(e),
        };
        // Bookkeeping is logged, never propagated: once a push is claimed, nothing may cut the
        // send short before it decides whether to release the claim.
        let bookkeeping = match outcome {
            Outcome::Delivered => {
                report.delivered += 1;
                store.delivered(&sub.id).await
            }
            Outcome::Gone => {
                report.gone += 1;
                log::info(&format!("push: subscription {} gone, deleted", sub.id));
                store.gone(&sub.id).await
            }
            Outcome::Failed(e) => {
                report.failed += 1;
                log::error(&format!(
                    "push {} {} → {}: {e}",
                    job.kind, job.reference, sub.id
                ));
                store.failed(&sub.id, &format!("{} {e}", now.utc_iso)).await
            }
        };
        if let Err(e) = bookkeeping {
            log::error(&format!("push bookkeeping: {e}"));
        }
    }
    log::info(&format!(
        "push {} {}: {} delivered, {} failed, {} gone",
        job.kind, job.reference, report.delivered, report.failed, report.gone
    ));
    if should_release(report.delivered, report.failed, report.gone) {
        store.release(&job.kind, &job.reference).await?;
        report.released = true;
    }
    Ok(report)
}

#[allow(clippy::too_many_arguments)]
async fn deliver<T: PushTransport>(
    transport: &T,
    vapid: &Vapid,
    sub: &Subscription,
    payload: &[u8],
    job: &PushJob,
    now: &Now,
    random: &mut dyn FnMut(&mut [u8]) -> Result<(), String>,
    auth_by_origin: &mut HashMap<String, String>,
) -> Result<Outcome, String> {
    let endpoint = kit_webpush::check_endpoint(&sub.endpoint)?;
    let origin = kit_webpush::audience(&endpoint);
    let authorization = match auth_by_origin.get(&origin) {
        Some(a) => a.clone(),
        None => {
            let a =
                kit_webpush::vapid_authorization(&vapid.key, &endpoint, &vapid.subject, now.secs)?;
            auth_by_origin.insert(origin, a.clone());
            a
        }
    };
    let ephemeral = ephemeral_key(random)?;
    let mut salt = [0u8; 16];
    random(&mut salt)?;
    let request = build_request(
        sub,
        endpoint,
        payload,
        job,
        &authorization,
        &ephemeral,
        &salt,
    )?;
    let (status, text) = transport.post(request).await?;
    Ok(match status {
        200..=299 => Outcome::Delivered,
        404 | 410 => Outcome::Gone,
        _ => {
            let text: String = text.chars().take(MAX_ERROR_LEN).collect();
            Outcome::Failed(format!("HTTP {status}: {}", text.trim()))
        }
    })
}

/// Encrypts `payload` for `sub` (RFC 8291) and sets the headers of RFC 8030/8292. `ephemeral` and
/// `salt` must be fresh per message.
pub fn build_request(
    sub: &Subscription,
    endpoint: Url,
    payload: &[u8],
    job: &PushJob,
    authorization: &str,
    ephemeral: &SecretKey,
    salt: &[u8; 16],
) -> Result<PushRequest, String> {
    let ua_public = kit_webpush::parse_p256dh(&sub.p256dh)?;
    let auth = kit_webpush::parse_auth(&sub.auth)?;
    let body = kit_webpush::encrypt(payload, &ua_public, &auth, ephemeral, salt)?;
    Ok(PushRequest {
        endpoint,
        headers: vec![
            ("Authorization", authorization.to_string()),
            ("Content-Encoding", "aes128gcm".into()),
            ("Content-Type", "application/octet-stream".into()),
            ("TTL", job.ttl_secs.to_string()),
            ("Urgency", job.urgency.as_str().into()),
        ],
        body,
    })
}

/// A fresh P-256 key per message (retry: a random 32 bytes is ≥ n with probability ~2⁻³²).
fn ephemeral_key(
    random: &mut dyn FnMut(&mut [u8]) -> Result<(), String>,
) -> Result<SecretKey, String> {
    for _ in 0..4 {
        let mut bytes = [0u8; 32];
        random(&mut bytes)?;
        if let Ok(k) = SecretKey::from_slice(&bytes) {
            return Ok(k);
        }
    }
    Err("could not generate an ephemeral key".into())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::job::{Audience, Urgency};

    const VAPID: &str = "yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw";

    #[test]
    fn now_from_ms() {
        let now = Now::from_ms(1_800_000_000_123).unwrap();
        assert_eq!(now.secs, 1_800_000_000);
        assert_eq!(now.utc_iso, "2027-01-15T08:00:00.123Z");
    }

    #[test]
    fn request_has_the_web_push_headers() {
        let sub = Subscription {
            id: "s".into(),
            user_email: "a@x.co".into(),
            endpoint: "https://fcm.googleapis.com/fcm/send/x".into(),
            p256dh: "BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4".into(),
            auth: "BTBZMqHH6r4Tts7J_aSIgg".into(),
        };
        let job = PushJob::new("due", "r", Audience::All, "T", "B", "/")
            .with_ttl(600)
            .with_urgency(Urgency::High);
        let key = kit_webpush::parse_private_key(VAPID).unwrap();
        let endpoint = kit_webpush::check_endpoint(&sub.endpoint).unwrap();
        let req = build_request(
            &sub,
            endpoint,
            b"{}",
            &job,
            "vapid t=x, k=y",
            &key,
            &[7; 16],
        )
        .unwrap();
        let h: HashMap<_, _> = req.headers.iter().cloned().collect();
        assert_eq!(h["Authorization"], "vapid t=x, k=y");
        assert_eq!(h["Content-Encoding"], "aes128gcm");
        assert_eq!(h["TTL"], "600");
        assert_eq!(h["Urgency"], "high");
        // salt ‖ rs ‖ idlen ‖ key ‖ record (2 bytes + delimiter + 16 tag).
        assert_eq!(&req.body[..16], &[7; 16]);
        assert_eq!(req.body.len(), 86 + 2 + 1 + 16);
    }

    #[test]
    fn ephemeral_key_retries_and_gives_up() {
        // An all-zero scalar is invalid: every try fails.
        let mut zeros = |b: &mut [u8]| {
            b.fill(0);
            Ok(())
        };
        assert!(ephemeral_key(&mut zeros).is_err());
        let mut tries = 0;
        let mut second = |b: &mut [u8]| {
            tries += 1;
            b.fill(if tries == 1 { 0 } else { 0x11 });
            Ok(())
        };
        assert!(ephemeral_key(&mut second).is_ok());
        let mut broken = |_: &mut [u8]| Err("no crypto".to_string());
        assert!(ephemeral_key(&mut broken).is_err());
    }
}
