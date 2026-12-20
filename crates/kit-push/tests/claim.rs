//! The `push_log` claim and the send loop against the real SQL: the reference migration and the
//! kit's statements run on SQLite (what D1 is), with a fake push service.
#![allow(clippy::unwrap_used, clippy::expect_used)]

use std::cell::RefCell;
use std::collections::HashMap;
use std::future::Future;
use std::pin::pin;
use std::task::{Context, Poll, Waker};

use kit_api::AppError;
use kit_push::sql;
use kit_push::{
    Audience, MIGRATION, Now, PushJob, PushRequest, PushStore, PushTransport, Subscription, Vapid,
    send_all,
};
use rusqlite::{Connection, OptionalExtension, params};

const VAPID: &str = "yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw";
const P256DH: &str =
    "BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4";
const AUTH: &str = "BTBZMqHH6r4Tts7J_aSIgg";

/// The futures here never wait: poll once.
fn block_on<F: Future>(f: F) -> F::Output {
    let mut f = pin!(f);
    let mut cx = Context::from_waker(Waker::noop());
    match f.as_mut().poll(&mut cx) {
        Poll::Ready(v) => v,
        Poll::Pending => panic!("pending"),
    }
}

fn db_err(e: rusqlite::Error) -> AppError {
    AppError::internal(e.to_string())
}

struct SqliteStore {
    conn: Connection,
}

impl SqliteStore {
    fn new() -> Self {
        let conn = Connection::open_in_memory().unwrap();
        conn.execute_batch(MIGRATION).unwrap();
        Self { conn }
    }

    fn subscribe(&self, id: &str, email: &str, endpoint: &str) {
        self.conn
            .execute(
                sql::UPSERT_SUBSCRIPTION,
                params![
                    id,
                    email,
                    endpoint,
                    P256DH,
                    AUTH,
                    "2027-01-01T00:00:00.000Z"
                ],
            )
            .unwrap();
    }

    fn ids(&self) -> Vec<String> {
        let mut st = self
            .conn
            .prepare("SELECT id FROM push_subscriptions ORDER BY id")
            .unwrap();
        st.query_map([], |r| r.get(0))
            .unwrap()
            .collect::<Result<_, _>>()
            .unwrap()
    }

    fn last_error(&self, id: &str) -> Option<String> {
        self.conn
            .query_row(
                "SELECT last_error FROM push_subscriptions WHERE id = ?1",
                [id],
                |r| r.get(0),
            )
            .unwrap()
    }

    fn logged(&self) -> i64 {
        self.conn
            .query_row("SELECT count(*) FROM push_log", [], |r| r.get(0))
            .unwrap()
    }
}

impl PushStore for SqliteStore {
    async fn subscriptions(&self) -> Result<Vec<Subscription>, AppError> {
        let mut st = self
            .conn
            .prepare(&format!("{} ORDER BY id", sql::SELECT_SUBSCRIPTIONS))
            .map_err(db_err)?;
        let rows = st
            .query_map([], |r| {
                Ok(Subscription {
                    id: r.get(0)?,
                    user_email: r.get(1)?,
                    endpoint: r.get(2)?,
                    p256dh: r.get(3)?,
                    auth: r.get(4)?,
                })
            })
            .map_err(db_err)?;
        rows.collect::<Result<_, _>>().map_err(db_err)
    }

    async fn claim(&self, kind: &str, reference: &str, sent_at: &str) -> Result<bool, AppError> {
        let row: Option<String> = self
            .conn
            .query_row(sql::CLAIM, params![kind, reference, sent_at], |r| r.get(0))
            .optional()
            .map_err(db_err)?;
        Ok(row.is_some())
    }

    async fn release(&self, kind: &str, reference: &str) -> Result<(), AppError> {
        self.conn
            .execute(sql::RELEASE, params![kind, reference])
            .map_err(db_err)?;
        Ok(())
    }

    async fn delivered(&self, id: &str) -> Result<(), AppError> {
        self.conn
            .execute(sql::CLEAR_ERROR, params![id])
            .map_err(db_err)?;
        Ok(())
    }

    async fn failed(&self, id: &str, error: &str) -> Result<(), AppError> {
        self.conn
            .execute(sql::SET_ERROR, params![error, id])
            .map_err(db_err)?;
        Ok(())
    }

    async fn gone(&self, id: &str) -> Result<(), AppError> {
        self.conn
            .execute(sql::DELETE_SUBSCRIPTION, params![id])
            .map_err(db_err)?;
        Ok(())
    }
}

/// Answers 201 unless the endpoint has a scripted status; records every POST.
#[derive(Default)]
struct FakePushService {
    status: RefCell<HashMap<String, u16>>,
    posts: RefCell<Vec<PushRequest>>,
}

impl FakePushService {
    fn answer(&self, endpoint: &str, status: u16) {
        self.status.borrow_mut().insert(endpoint.into(), status);
    }

    fn posted_to(&self) -> Vec<String> {
        self.posts
            .borrow()
            .iter()
            .map(|r| r.endpoint.to_string())
            .collect()
    }
}

impl PushTransport for FakePushService {
    async fn post(&self, request: PushRequest) -> Result<(u16, String), String> {
        let status = self
            .status
            .borrow()
            .get(request.endpoint.as_str())
            .copied()
            .unwrap_or(201);
        self.posts.borrow_mut().push(request);
        Ok((status, if status < 300 { "" } else { "nope" }.into()))
    }
}

const A: &str = "https://fcm.googleapis.com/fcm/send/a";
const B: &str = "https://web.push.apple.com/b";

fn job(reference: &str, audience: Audience) -> PushJob {
    PushJob::new(
        "due",
        reference,
        audience,
        "Recordatorio",
        "cuerpo-secreto",
        "/",
    )
}

fn send(store: &SqliteStore, push: &FakePushService, jobs: &[PushJob]) -> Vec<kit_push::JobReport> {
    let vapid = Vapid::new(VAPID, "mailto:admin@example.com").unwrap();
    let now = Now::from_ms(1_800_000_000_000).unwrap();
    let mut n = 0u8;
    let mut random = |b: &mut [u8]| {
        n = n.wrapping_add(1);
        b.fill(n.max(1));
        Ok(())
    };
    block_on(send_all(store, push, &vapid, jobs, &now, &mut random)).unwrap()
}

#[test]
fn two_claims_of_the_same_kind_and_ref_send_once() {
    let store = SqliteStore::new();
    store.subscribe("1", "a@x.co", A);
    let push = FakePushService::default();
    let j = job("item@2027-01-16", Audience::All);

    let first = send(&store, &push, std::slice::from_ref(&j));
    assert!(first[0].claimed);
    assert_eq!(first[0].delivered, 1);
    let second = send(&store, &push, std::slice::from_ref(&j));
    assert!(!second[0].claimed);
    assert_eq!(second[0].delivered, 0);
    assert_eq!(push.posted_to(), [A]);
    assert_eq!(store.logged(), 1);

    // Another ref, or the same ref of another kind, is another push.
    let other_kind = PushJob::new("due_end", "item@2027-01-16", Audience::All, "", "", "/");
    send(
        &store,
        &push,
        &[job("item@2027-01-17", Audience::All), other_kind],
    );
    assert_eq!(push.posted_to().len(), 3);
}

#[test]
fn the_claim_is_atomic_in_sql() {
    let store = SqliteStore::new();
    assert!(block_on(store.claim("k", "r", "t1")).unwrap());
    assert!(!block_on(store.claim("k", "r", "t2")).unwrap());
    block_on(store.release("k", "r")).unwrap();
    assert!(block_on(store.claim("k", "r", "t3")).unwrap());
}

#[test]
fn a_failed_send_is_released_and_retried() {
    let store = SqliteStore::new();
    store.subscribe("1", "a@x.co", A);
    let push = FakePushService::default();
    push.answer(A, 500);
    let j = job("r", Audience::All);

    let r = send(&store, &push, std::slice::from_ref(&j));
    assert_eq!((r[0].failed, r[0].released), (1, true));
    assert_eq!(store.logged(), 0);
    let err = store.last_error("1").unwrap();
    assert!(err.contains("HTTP 500: nope"), "{err}");

    // Next minute the push service is back: it goes out and the error is cleared.
    push.answer(A, 201);
    let r = send(&store, &push, std::slice::from_ref(&j));
    assert_eq!((r[0].delivered, r[0].released), (1, false));
    assert_eq!(store.last_error("1"), None);
    assert_eq!(push.posted_to().len(), 2);
    // And then never again.
    send(&store, &push, &[j]);
    assert_eq!(push.posted_to().len(), 2);
}

#[test]
fn a_gone_subscription_is_deleted_and_the_push_retried_with_the_others() {
    let store = SqliteStore::new();
    store.subscribe("1", "a@x.co", A);
    store.subscribe("2", "b@x.co", B);
    let push = FakePushService::default();
    push.answer(A, 410);
    // a@x.co is the audience: only their subscription is tried.
    let j = job("r", Audience::email("A@x.co"));

    let r = send(&store, &push, std::slice::from_ref(&j));
    assert_eq!((r[0].gone, r[0].released), (1, true));
    assert_eq!(store.ids(), ["2"]);
    // a@x.co has no subscriptions left: the retry goes to everyone.
    let r = send(&store, &push, &[j]);
    assert_eq!(r[0].delivered, 1);
    assert_eq!(push.posted_to(), [A, B]);
}

#[test]
fn some_delivered_keeps_the_claim() {
    let store = SqliteStore::new();
    store.subscribe("1", "a@x.co", A);
    store.subscribe("2", "a@x.co", B);
    let push = FakePushService::default();
    push.answer(A, 404);
    let r = send(&store, &push, &[job("r", Audience::All)]);
    assert_eq!((r[0].delivered, r[0].gone, r[0].released), (1, 1, false));
    assert_eq!(store.logged(), 1);
    assert_eq!(store.ids(), ["2"]);
}

#[test]
fn without_subscriptions_nothing_is_claimed() {
    let store = SqliteStore::new();
    let push = FakePushService::default();
    assert!(send(&store, &push, &[job("r", Audience::All)]).is_empty());
    assert_eq!(store.logged(), 0);
}

#[test]
fn a_bad_subscription_fails_without_stopping_the_others() {
    let store = SqliteStore::new();
    store.subscribe("1", "a@x.co", "https://evil.example/x");
    store.subscribe("2", "b@x.co", B);
    let push = FakePushService::default();
    let r = send(&store, &push, &[job("r", Audience::All)]);
    assert_eq!((r[0].delivered, r[0].failed), (1, 1));
    assert!(
        store
            .last_error("1")
            .unwrap()
            .contains("unknown push service")
    );
    assert_eq!(push.posted_to(), [B]);
}

#[test]
fn resubscribing_replaces_keys_and_clears_the_error() {
    let store = SqliteStore::new();
    store.subscribe("1", "a@x.co", A);
    block_on(store.failed("1", "boom")).unwrap();
    // Same endpoint, another id and owner: upsert by endpoint.
    store.subscribe("9", "b@x.co", A);
    assert_eq!(store.ids(), ["1"]);
    assert_eq!(store.last_error("1"), None);
    let owner: String = store
        .conn
        .query_row("SELECT user_email FROM push_subscriptions", [], |r| {
            r.get(0)
        })
        .unwrap();
    assert_eq!(owner, "b@x.co");
    store
        .conn
        .execute(sql::DELETE_SUBSCRIPTION_BY_ENDPOINT, [A])
        .unwrap();
    assert!(store.ids().is_empty());
}

#[test]
fn the_log_is_pruned_and_read_back_by_sent_at() {
    let store = SqliteStore::new();
    for (r, at) in [
        ("old", "2026-11-01T00:00:00.000Z"),
        ("new", "2027-01-01T00:00:00.000Z"),
    ] {
        assert!(block_on(store.claim("k", r, at)).unwrap());
    }
    let since: Vec<String> = {
        let mut st = store.conn.prepare(sql::SELECT_LOGGED_SINCE).unwrap();
        st.query_map(["2026-12-01T00:00:00.000Z"], |r| r.get(1))
            .unwrap()
            .collect::<Result<_, _>>()
            .unwrap()
    };
    assert_eq!(since, ["new"]);
    store
        .conn
        .execute(sql::PRUNE_LOG, ["2026-12-01T00:00:00.000Z"])
        .unwrap();
    assert_eq!(store.logged(), 1);
}

#[test]
fn the_push_is_encrypted_for_the_subscription() {
    let store = SqliteStore::new();
    store.subscribe("1", "a@x.co", A);
    let push = FakePushService::default();
    send(&store, &push, &[job("r", Audience::All).with_ttl(600)]);
    let posts = push.posts.borrow();
    let h: HashMap<_, _> = posts[0].headers.iter().cloned().collect();
    assert!(h["Authorization"].starts_with("vapid t="));
    assert_eq!(h["TTL"], "600");
    assert_eq!(h["Urgency"], "normal");
    // The JSON payload is not in the clear.
    let body = String::from_utf8_lossy(&posts[0].body);
    assert!(!body.contains("cuerpo-secreto"));
}
