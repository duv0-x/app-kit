//! What the app hands to the kit: one [`PushJob`] per push, with its `push_log` key, payload and
//! audience. Pure.

use crate::dto::PushMessage;

/// Who a push goes to.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Audience {
    /// Every subscription.
    All,
    /// The subscriptions of this (lowercased) email; every subscription if it has none.
    Email(String),
}

impl Audience {
    /// The subscriptions of `email` (trimmed and lowercased here).
    pub fn email(email: &str) -> Self {
        Self::Email(email.trim().to_lowercase())
    }
}

/// `Urgency` of a push (RFC 8030 §5.3).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub enum Urgency {
    VeryLow,
    Low,
    #[default]
    Normal,
    High,
}

impl Urgency {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::VeryLow => "very-low",
            Self::Low => "low",
            Self::Normal => "normal",
            Self::High => "high",
        }
    }
}

/// One push to send.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PushJob {
    /// `push_log.kind`, chosen by the app (`due`, `reminder`…).
    pub kind: String,
    /// `push_log.ref`: what makes this push unique within its kind (`<item_id>@<date>`…).
    pub reference: String,
    /// The JSON payload the service worker shows.
    pub message: PushMessage,
    pub audience: Audience,
    /// `TTL`: past this, the push service drops the push (stale by then).
    pub ttl_secs: u32,
    pub urgency: Urgency,
}

impl PushJob {
    /// Default `TTL`: 12 h.
    pub const DEFAULT_TTL_SECS: u32 = 12 * 60 * 60;

    /// A job whose notification tag is `<kind>:<ref>` (a repeat replaces, not stacks), with the
    /// default `TTL` and `Urgency: normal`.
    pub fn new(
        kind: impl Into<String>,
        reference: impl Into<String>,
        audience: Audience,
        title: impl Into<String>,
        body: impl Into<String>,
        url: impl Into<String>,
    ) -> Self {
        let kind = kind.into();
        let reference = reference.into();
        let tag = format!("{kind}:{reference}");
        Self {
            message: PushMessage {
                title: title.into(),
                body: body.into(),
                url: url.into(),
                tag,
            },
            kind,
            reference,
            audience,
            ttl_secs: Self::DEFAULT_TTL_SECS,
            urgency: Urgency::default(),
        }
    }

    pub fn with_ttl(mut self, secs: u32) -> Self {
        self.ttl_secs = secs;
        self
    }

    pub fn with_urgency(mut self, urgency: Urgency) -> Self {
        self.urgency = urgency;
        self
    }
}

/// The subscriptions a push goes to: those of the audience's email, or all of them if that email
/// has none (or the audience is everyone).
pub fn recipients<'a, T>(
    subs: &'a [T],
    email_of: impl Fn(&T) -> &str,
    audience: &Audience,
) -> Vec<&'a T> {
    if let Audience::Email(email) = audience {
        let own: Vec<&T> = subs
            .iter()
            .filter(|s| email_of(s).trim().to_lowercase() == *email)
            .collect();
        if !own.is_empty() {
            return own;
        }
    }
    subs.iter().collect()
}

/// Whether a send releases its claim so the next cron minute retries: nobody got the push and
/// some failure may be transient, or some subscription was gone (deleted: the next minute picks
/// other recipients, e.g. everyone once the audience has no subscriptions left).
pub fn should_release(delivered: usize, failed: usize, gone: usize) -> bool {
    delivered == 0 && (failed > 0 || gone > 0)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn recipients_fall_back_to_all() {
        let subs = ["D@x.co", "d@x.co ", "m@x.co"];
        fn email<'a>(s: &'a &str) -> &'a str {
            s
        }
        let mine = Audience::email(" D@X.co");
        assert_eq!(recipients(&subs, email, &mine), [&"D@x.co", &"d@x.co "]);
        let nobody = Audience::email("z@x.co");
        assert_eq!(recipients(&subs, email, &nobody).len(), 3);
        assert_eq!(recipients(&subs, email, &Audience::All).len(), 3);
        let empty: [&str; 0] = [];
        assert!(recipients(&empty, email, &mine).is_empty());
    }

    #[test]
    fn claim_is_released_only_when_nobody_got_it() {
        assert!(should_release(0, 2, 0));
        assert!(should_release(0, 0, 1));
        assert!(should_release(0, 1, 1));
        assert!(!should_release(1, 1, 1));
        // No recipients at all (send_all returns before claiming).
        assert!(!should_release(0, 0, 0));
    }

    #[test]
    fn job_tag_and_defaults() {
        let job = PushJob::new("due", "item@2027-01-16", Audience::All, "T", "B", "/mes")
            .with_ttl(60)
            .with_urgency(Urgency::High);
        assert_eq!(job.message.tag, "due:item@2027-01-16");
        assert_eq!(job.message.url, "/mes");
        assert_eq!(job.ttl_secs, 60);
        assert_eq!(job.urgency.as_str(), "high");
        let plain = PushJob::new("k", "r", Audience::All, "", "", "/");
        assert_eq!(plain.ttl_secs, PushJob::DEFAULT_TTL_SECS);
        assert_eq!(plain.urgency, Urgency::Normal);
    }
}
