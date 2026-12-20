//! DTOs of the push routes and the push payload, exported with ts-rs to `@app-kit/push`. Same
//! shapes as ohmydog: the client and service worker of `@app-kit/push` use them.

use serde::{Deserialize, Serialize};
use ts_rs::TS;

/// `GET /api/push/vapid-public-key`: the VAPID public key (base64url, uncompressed P-256), the
/// `applicationServerKey` of `pushManager.subscribe`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[ts(export, export_to = "push/src/types/")]
pub struct VapidPublicKey {
    pub key: String,
}

/// `keys` of `PushSubscription.toJSON()`, base64url.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[ts(export, export_to = "push/src/types/")]
pub struct PushKeys {
    pub p256dh: String,
    pub auth: String,
}

/// `POST /api/push/subscriptions`: `PushSubscription.toJSON()` as is (`expirationTime` and any
/// other field are ignored). Upsert by `endpoint`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[ts(export, export_to = "push/src/types/")]
pub struct PushSubscriptionInput {
    pub endpoint: String,
    pub keys: PushKeys,
}

impl PushSubscriptionInput {
    /// Trims and validates: a known push service over https, a P-256 `p256dh`, a 16-byte `auth`.
    pub fn validate(self) -> Result<Self, String> {
        let endpoint = self.endpoint.trim().to_string();
        kit_webpush::check_endpoint(&endpoint)?;
        let p256dh = self.keys.p256dh.trim().to_string();
        let auth = self.keys.auth.trim().to_string();
        kit_webpush::parse_p256dh(&p256dh)?;
        kit_webpush::parse_auth(&auth)?;
        Ok(Self {
            endpoint,
            keys: PushKeys { p256dh, auth },
        })
    }
}

/// `DELETE /api/push/subscriptions`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[ts(export, export_to = "push/src/types/")]
pub struct PushUnsubscribe {
    pub endpoint: String,
}

/// Payload of every push (JSON, read by the service worker).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[ts(export, export_to = "push/src/types/")]
pub struct PushMessage {
    pub title: String,
    pub body: String,
    /// Path the notification opens, e.g. `/hoy`.
    pub url: String,
    /// `<kind>:<ref>`: the notification tag (a repeat replaces, not stacks).
    pub tag: String,
}

#[cfg(test)]
mod tests {
    use super::*;

    const KEY: &str =
        "BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4";
    const AUTH: &str = "BTBZMqHH6r4Tts7J_aSIgg";

    fn input(endpoint: &str, p256dh: &str, auth: &str) -> Result<PushSubscriptionInput, String> {
        PushSubscriptionInput {
            endpoint: endpoint.into(),
            keys: PushKeys {
                p256dh: p256dh.into(),
                auth: auth.into(),
            },
        }
        .validate()
    }

    #[test]
    fn subscription_input_is_validated() {
        let sub = input(" https://fcm.googleapis.com/fcm/send/x ", KEY, AUTH).unwrap();
        assert_eq!(sub.endpoint, "https://fcm.googleapis.com/fcm/send/x");
        assert!(input("https://example.com/x", KEY, AUTH).is_err());
        assert!(input("https://fcm.googleapis.com/x", "BCVx", AUTH).is_err());
        assert!(input("https://fcm.googleapis.com/x", KEY, "short").is_err());
    }

    #[test]
    fn subscription_json_has_the_to_json_shape() {
        // `PushSubscription.toJSON()` carries `expirationTime`: ignored.
        let json = format!(
            r#"{{"endpoint":"https://web.push.apple.com/QG","expirationTime":null,"keys":{{"p256dh":"{KEY}","auth":"{AUTH}"}}}}"#
        );
        let parsed: PushSubscriptionInput = serde_json::from_str(&json).unwrap();
        assert!(parsed.validate().is_ok());
    }
}
