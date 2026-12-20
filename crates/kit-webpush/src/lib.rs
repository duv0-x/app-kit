//! Web Push without the `web-push` crate (it needs OpenSSL and does not build for Wasm):
//! message encryption `aes128gcm` (RFC 8291 over RFC 8188) and VAPID ES256 (RFC 8292), with
//! RustCrypto. Pure: randomness (ephemeral key, salt) and time come in as arguments, so the
//! encryption is tested byte for byte against the RFC 8291 vector. No `getrandom` on wasm32.
//!
//! The runtime (subscriptions, `push_log`, delivery) lives in `kit-push`.

use aes_gcm::aead::Aead;
use aes_gcm::{Aes128Gcm, KeyInit, Nonce};
use base64::Engine;
use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use hkdf::Hkdf;
use p256::ecdsa::signature::Signer;
use p256::ecdsa::{Signature, SigningKey};
use p256::elliptic_curve::sec1::ToEncodedPoint;
use serde::Serialize;
use sha2::Sha256;

pub use p256::{PublicKey, SecretKey};
pub use url::Url;

/// Record size written in the header. One record holds the whole message.
const RECORD_SIZE: u32 = 4096;
/// Push services accept 4096 bytes of encrypted body (header included).
const MAX_BODY: usize = 4096;
/// AES-GCM tag (16) + padding delimiter (1).
const RECORD_OVERHEAD: usize = 17;
/// Header: salt (16) + rs (4) + idlen (1) + uncompressed P-256 key (65).
const HEADER_LEN: usize = 16 + 4 + 1 + 65;
/// Largest plaintext whose body push services accept (3993 bytes).
pub const MAX_PLAINTEXT: usize = MAX_BODY - HEADER_LEN - RECORD_OVERHEAD;
/// RFC 8292: the JWT must expire within 24 h.
pub const VAPID_TTL_SECS: i64 = 12 * 60 * 60;
pub const MAX_ENDPOINT_LEN: usize = 2048;

/// Hosts of the push services browsers use. The Worker POSTs to the endpoint a client sends, so
/// only these are accepted (no SSRF to anything else).
const PUSH_HOSTS: &[&str] = &[
    "fcm.googleapis.com",
    "push.services.mozilla.com",
    "push.apple.com",
    "notify.windows.com",
];

pub fn b64(bytes: &[u8]) -> String {
    URL_SAFE_NO_PAD.encode(bytes)
}

/// base64url, padding and the standard alphabet tolerated (`PushSubscription.toJSON()` is
/// unpadded base64url, but keys pasted by hand sometimes are not).
pub fn b64_decode(s: &str) -> Result<Vec<u8>, String> {
    let s = s
        .trim()
        .trim_end_matches('=')
        .replace('+', "-")
        .replace('/', "_");
    URL_SAFE_NO_PAD
        .decode(s)
        .map_err(|_| "not base64url".to_string())
}

/// Uncompressed SEC1 encoding (65 bytes, `0x04‖x‖y`).
pub fn public_key_bytes(key: &PublicKey) -> Vec<u8> {
    key.to_encoded_point(false).as_bytes().to_vec()
}

/// The VAPID private key: a P-256 scalar, 32 bytes in base64url (`web-push generate-vapid-keys`).
pub fn parse_private_key(b64url: &str) -> Result<SecretKey, String> {
    let bytes = b64_decode(b64url)?;
    if bytes.len() != 32 {
        return Err("VAPID private key must be 32 bytes".into());
    }
    SecretKey::from_slice(&bytes).map_err(|_| "invalid P-256 private key".to_string())
}

/// `keys.p256dh` of a subscription: an uncompressed P-256 point.
pub fn parse_p256dh(b64url: &str) -> Result<PublicKey, String> {
    let bytes = b64_decode(b64url).map_err(|e| format!("keys.p256dh: {e}"))?;
    if bytes.len() != 65 || bytes[0] != 0x04 {
        return Err("keys.p256dh: must be an uncompressed P-256 key (65 bytes)".into());
    }
    PublicKey::from_sec1_bytes(&bytes).map_err(|_| "keys.p256dh: not a P-256 point".to_string())
}

/// `keys.auth` of a subscription: 16 random bytes.
pub fn parse_auth(b64url: &str) -> Result<[u8; 16], String> {
    let bytes = b64_decode(b64url).map_err(|e| format!("keys.auth: {e}"))?;
    bytes
        .try_into()
        .map_err(|_| "keys.auth: must be 16 bytes".to_string())
}

/// An endpoint must be `https` on a known push service host.
pub fn check_endpoint(endpoint: &str) -> Result<Url, String> {
    if endpoint.len() > MAX_ENDPOINT_LEN {
        return Err("endpoint: too long".into());
    }
    let url = Url::parse(endpoint).map_err(|_| "endpoint: not a URL".to_string())?;
    if url.scheme() != "https" {
        return Err("endpoint: must be https".into());
    }
    let host = url
        .host_str()
        .map(str::to_ascii_lowercase)
        .unwrap_or_default();
    let known = PUSH_HOSTS
        .iter()
        .any(|h| host == *h || host.ends_with(&format!(".{h}")));
    if !known {
        return Err("endpoint: unknown push service".into());
    }
    Ok(url)
}

/// Encrypts a push message (RFC 8291 §3.4) into the `aes128gcm` body: header + one record.
///
/// `as_secret` is the sender's ephemeral key and `salt` 16 random bytes, both fresh per message.
pub fn encrypt(
    plaintext: &[u8],
    ua_public: &PublicKey,
    auth_secret: &[u8; 16],
    as_secret: &SecretKey,
    salt: &[u8; 16],
) -> Result<Vec<u8>, String> {
    if plaintext.len() > MAX_PLAINTEXT {
        return Err(format!("push payload over {MAX_PLAINTEXT} bytes"));
    }
    let ua_bytes = public_key_bytes(ua_public);
    let as_bytes = public_key_bytes(&as_secret.public_key());

    let shared = p256::ecdh::diffie_hellman(as_secret.to_nonzero_scalar(), ua_public.as_affine());
    // IKM = HKDF(auth_secret, ecdh_secret, "WebPush: info" ‖ 0x00 ‖ ua_public ‖ as_public, 32)
    let mut ikm = [0u8; 32];
    Hkdf::<Sha256>::new(Some(auth_secret), shared.raw_secret_bytes())
        .expand_multi_info(&[b"WebPush: info\0", &ua_bytes, &as_bytes], &mut ikm)
        .map_err(|_| "hkdf: ikm".to_string())?;
    let prk = Hkdf::<Sha256>::new(Some(salt), &ikm);
    let mut cek = [0u8; 16];
    let mut nonce = [0u8; 12];
    prk.expand(b"Content-Encoding: aes128gcm\0", &mut cek)
        .map_err(|_| "hkdf: cek".to_string())?;
    prk.expand(b"Content-Encoding: nonce\0", &mut nonce)
        .map_err(|_| "hkdf: nonce".to_string())?;

    // Single (last) record: plaintext ‖ 0x02, no further padding.
    let mut record = Vec::with_capacity(plaintext.len() + 1);
    record.extend_from_slice(plaintext);
    record.push(0x02);
    let cipher = Aes128Gcm::new_from_slice(&cek).map_err(|_| "aes: key".to_string())?;
    let sealed = cipher
        .encrypt(Nonce::from_slice(&nonce), record.as_slice())
        .map_err(|_| "aes: encrypt".to_string())?;

    let mut body = Vec::with_capacity(HEADER_LEN + sealed.len());
    body.extend_from_slice(salt);
    body.extend_from_slice(&RECORD_SIZE.to_be_bytes());
    body.push(65);
    body.extend_from_slice(&as_bytes);
    body.extend_from_slice(&sealed);
    Ok(body)
}

#[derive(Serialize)]
struct JwtHeader {
    typ: &'static str,
    alg: &'static str,
}

#[derive(Serialize)]
struct VapidClaims<'a> {
    aud: &'a str,
    exp: i64,
    sub: &'a str,
}

/// The `aud` of a VAPID JWT: the origin of the push endpoint.
pub fn audience(endpoint: &Url) -> String {
    endpoint.origin().ascii_serialization()
}

/// VAPID JWT (RFC 8292 §2): ES256 over `{aud, exp, sub}`, signature as raw `r‖s`.
pub fn vapid_jwt(
    key: &SigningKey,
    aud: &str,
    subject: &str,
    now_secs: i64,
) -> Result<String, String> {
    let header = serde_json::to_vec(&JwtHeader {
        typ: "JWT",
        alg: "ES256",
    })
    .map_err(|e| e.to_string())?;
    let claims = serde_json::to_vec(&VapidClaims {
        aud,
        exp: now_secs + VAPID_TTL_SECS,
        sub: subject,
    })
    .map_err(|e| e.to_string())?;
    let signing_input = format!("{}.{}", b64(&header), b64(&claims));
    // RFC 6979 deterministic nonce: no RNG needed.
    let signature: Signature = key.sign(signing_input.as_bytes());
    Ok(format!("{signing_input}.{}", b64(&signature.to_bytes())))
}

/// `Authorization` header value: `vapid t=<jwt>, k=<public key>` (RFC 8292 §3).
pub fn vapid_authorization(
    vapid: &SecretKey,
    endpoint: &Url,
    subject: &str,
    now_secs: i64,
) -> Result<String, String> {
    let jwt = vapid_jwt(
        &SigningKey::from(vapid),
        &audience(endpoint),
        subject,
        now_secs,
    )?;
    Ok(format!(
        "vapid t={jwt}, k={}",
        b64(&public_key_bytes(&vapid.public_key()))
    ))
}

#[cfg(test)]
mod tests {
    use super::*;
    use p256::ecdsa::VerifyingKey;
    use p256::ecdsa::signature::Verifier;

    fn d(s: &str) -> Vec<u8> {
        b64_decode(s).expect("test base64")
    }

    /// RFC 8291, Appendix A.
    #[test]
    fn rfc8291_test_vector() {
        let plaintext = b"When I grow up, I want to be a watermelon";
        let as_secret = parse_private_key("yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw").unwrap();
        assert_eq!(
            b64(&public_key_bytes(&as_secret.public_key())),
            "BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8"
        );
        let ua_public = parse_p256dh(
            "BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4",
        )
        .unwrap();
        let auth = parse_auth("BTBZMqHH6r4Tts7J_aSIgg").unwrap();
        let salt: [u8; 16] = d("DGv6ra1nlYgDCS1FRnbzlw").try_into().unwrap();
        let body = encrypt(plaintext, &ua_public, &auth, &as_secret, &salt).unwrap();
        assert_eq!(
            b64(&body),
            "DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN"
        );
    }

    #[test]
    fn oversized_payload_is_rejected() {
        let as_secret = parse_private_key("yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw").unwrap();
        let ua = as_secret.public_key();
        let big = vec![b'x'; MAX_PLAINTEXT + 1];
        assert!(encrypt(&big, &ua, &[0; 16], &as_secret, &[0; 16]).is_err());
        let fits = vec![b'x'; MAX_PLAINTEXT];
        let body = encrypt(&fits, &ua, &[0; 16], &as_secret, &[0; 16]).unwrap();
        assert_eq!(body.len(), MAX_BODY);
    }

    #[test]
    fn vapid_jwt_is_valid_es256() {
        let key = parse_private_key("yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw").unwrap();
        let endpoint = check_endpoint("https://fcm.googleapis.com/fcm/send/abc:def").unwrap();
        let header =
            vapid_authorization(&key, &endpoint, "https://app.example", 1_800_000_000).unwrap();
        let (t, k) = header
            .strip_prefix("vapid t=")
            .and_then(|r| r.split_once(", k="))
            .expect("vapid t=…, k=…");
        assert_eq!(k, b64(&public_key_bytes(&key.public_key())));

        let parts: Vec<&str> = t.split('.').collect();
        assert_eq!(parts.len(), 3);
        let header: serde_json::Value = serde_json::from_slice(&d(parts[0])).unwrap();
        assert_eq!(header["alg"], "ES256");
        let claims: serde_json::Value = serde_json::from_slice(&d(parts[1])).unwrap();
        assert_eq!(claims["aud"], "https://fcm.googleapis.com");
        assert_eq!(claims["sub"], "https://app.example");
        assert_eq!(claims["exp"], 1_800_000_000 + VAPID_TTL_SECS);

        let sig = Signature::from_slice(&d(parts[2])).expect("r‖s, 64 bytes");
        let verifying = VerifyingKey::from_sec1_bytes(&d(k)).unwrap();
        let signing_input = format!("{}.{}", parts[0], parts[1]);
        assert!(verifying.verify(signing_input.as_bytes(), &sig).is_ok());
        assert!(verifying.verify(b"tampered", &sig).is_err());
    }

    #[test]
    fn audience_keeps_a_non_default_port() {
        let u = Url::parse("https://web.push.apple.com:8443/QGx").unwrap();
        assert_eq!(audience(&u), "https://web.push.apple.com:8443");
    }

    #[test]
    fn endpoints_are_limited_to_push_services() {
        for ok in [
            "https://fcm.googleapis.com/fcm/send/x",
            "https://web.push.apple.com/QGx",
            "https://updates.push.services.mozilla.com/wpush/v2/x",
            "https://wns2-bl2p.notify.windows.com/w/?token=x",
        ] {
            assert!(check_endpoint(ok).is_ok(), "{ok}");
        }
        for bad in [
            "http://fcm.googleapis.com/fcm/send/x",
            "https://evil.example/fcm.googleapis.com",
            "https://fcm.googleapis.com.evil.example/x",
            "https://notpush.apple.com/x",
            "https://169.254.169.254/latest",
            "not a url",
        ] {
            assert!(check_endpoint(bad).is_err(), "{bad}");
        }
        let long = format!(
            "https://fcm.googleapis.com/{}",
            "a".repeat(MAX_ENDPOINT_LEN)
        );
        assert!(check_endpoint(&long).is_err());
    }

    #[test]
    fn subscription_keys_are_validated() {
        assert!(parse_auth("BTBZMqHH6r4Tts7J_aSIgg").is_ok());
        assert!(parse_auth("BTBZMqHH6r4Tts7J_aSIgg==").is_ok());
        assert!(parse_auth("BTBZMqHH6r4T").is_err());
        assert!(parse_auth("not base64!").is_err());
        // Compressed point (33 bytes) and a 65-byte value off the curve are rejected.
        let key = parse_private_key("yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw").unwrap();
        let compressed = key.public_key().to_encoded_point(true);
        assert!(parse_p256dh(&b64(compressed.as_bytes())).is_err());
        let mut off_curve = public_key_bytes(&key.public_key());
        off_curve[64] ^= 1;
        assert!(parse_p256dh(&b64(&off_curve)).is_err());
        assert!(parse_private_key("AAAA").is_err());
        assert!(parse_private_key(&b64(&[0u8; 32])).is_err());
    }
}
