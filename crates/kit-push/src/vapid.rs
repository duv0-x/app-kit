//! The VAPID key pair and subject of the app.

use kit_webpush::SecretKey;

/// `VAPID_PRIVATE_KEY` parsed, and `VAPID_SUBJECT` (`mailto:` or `https:` of the app).
#[derive(Clone)]
pub struct Vapid {
    pub key: SecretKey,
    pub subject: String,
}

impl std::fmt::Debug for Vapid {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("Vapid")
            .field("subject", &self.subject)
            .finish_non_exhaustive()
    }
}

impl Vapid {
    /// `private_key`: 32 bytes in base64url (`web-push generate-vapid-keys`).
    pub fn new(private_key: &str, subject: &str) -> Result<Self, String> {
        let subject = subject.trim();
        if subject.is_empty() {
            return Err("VAPID_SUBJECT is empty".into());
        }
        let key = kit_webpush::parse_private_key(private_key)
            .map_err(|e| format!("VAPID_PRIVATE_KEY: {e}"))?;
        Ok(Self {
            key,
            subject: subject.to_string(),
        })
    }

    /// From `VAPID_PRIVATE_KEY` (secret) and `VAPID_SUBJECT` (var); `None`, logged, when missing
    /// or invalid.
    pub fn from_env(env: &worker::Env) -> Option<Self> {
        match Self::new(
            &env_str(env, "VAPID_PRIVATE_KEY"),
            &env_str(env, "VAPID_SUBJECT"),
        ) {
            Ok(v) => Some(v),
            Err(e) => {
                crate::log::error(&format!("push: not configured: {e}"));
                None
            }
        }
    }

    /// The public key (base64url, uncompressed P-256) derived from the private one.
    pub fn public_key_b64(&self) -> String {
        kit_webpush::b64(&kit_webpush::public_key_bytes(&self.key.public_key()))
    }
}

/// A secret, else a var, else empty.
pub(crate) fn env_str(env: &worker::Env, name: &str) -> String {
    env.secret(name)
        .map(|v| v.to_string())
        .or_else(|_| env.var(name).map(|v| v.to_string()))
        .unwrap_or_default()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn vapid_is_validated() {
        let v = Vapid::new(
            " yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw ",
            " mailto:a@x.co ",
        )
        .unwrap();
        assert_eq!(v.subject, "mailto:a@x.co");
        assert_eq!(
            v.public_key_b64(),
            "BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8"
        );
        assert!(!format!("{v:?}").contains("yfWP"));
        assert!(Vapid::new("yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw", " ").is_err());
        assert!(Vapid::new("", "mailto:a@x.co").is_err());
    }
}
