//! The SQL of the kit, shared by the D1 store and the tests (which run it on SQLite).

/// Reference migration (`push_subscriptions`, `push_log`): the app template copies it as `0001`.
pub const MIGRATION: &str = include_str!("../migrations/0001_push.sql");

/// Upsert by `endpoint`: a resubscribed device replaces its keys and clears `last_error`.
/// `?1` id, `?2` email, `?3` endpoint, `?4` p256dh, `?5` auth, `?6` created_at.
pub const UPSERT_SUBSCRIPTION: &str = "INSERT INTO push_subscriptions \
     (id, user_email, endpoint, p256dh, auth, created_at, last_error) \
     VALUES (?1, ?2, ?3, ?4, ?5, ?6, NULL) \
     ON CONFLICT (endpoint) DO UPDATE SET user_email = excluded.user_email, \
       p256dh = excluded.p256dh, auth = excluded.auth, last_error = NULL";

/// `?1` endpoint.
pub const DELETE_SUBSCRIPTION_BY_ENDPOINT: &str =
    "DELETE FROM push_subscriptions WHERE endpoint = ?1";

pub const SELECT_SUBSCRIPTIONS: &str =
    "SELECT id, user_email, endpoint, p256dh, auth FROM push_subscriptions";

/// The claim: returns a row only to the first caller of a `(kind, ref)`.
/// `?1` kind, `?2` ref, `?3` sent_at.
pub const CLAIM: &str = "INSERT INTO push_log (kind, ref, sent_at) VALUES (?1, ?2, ?3) \
     ON CONFLICT (kind, ref) DO NOTHING RETURNING kind";

/// `?1` kind, `?2` ref.
pub const RELEASE: &str = "DELETE FROM push_log WHERE kind = ?1 AND ref = ?2";

/// `?1` id.
pub const CLEAR_ERROR: &str =
    "UPDATE push_subscriptions SET last_error = NULL WHERE id = ?1 AND last_error IS NOT NULL";

/// `?1` error, `?2` id.
pub const SET_ERROR: &str = "UPDATE push_subscriptions SET last_error = ?1 WHERE id = ?2";

/// `?1` id.
pub const DELETE_SUBSCRIPTION: &str = "DELETE FROM push_subscriptions WHERE id = ?1";

/// `?1` sent_at lower bound (UTC ISO-8601).
pub const SELECT_LOGGED_SINCE: &str = "SELECT kind, ref FROM push_log WHERE sent_at >= ?1";

/// `?1` sent_at upper bound (UTC ISO-8601).
pub const PRUNE_LOG: &str = "DELETE FROM push_log WHERE sent_at < ?1";
