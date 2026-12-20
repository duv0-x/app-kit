//! Cloudflare Access for a Worker behind it: every `/api/*` request carries
//! `Cf-Access-Jwt-Assertion`. [`authenticate`] verifies it (RS256 against the team's certs, `iss`,
//! `aud`, `exp`/`nbf`) and requires its email in the allowlist, returning the lowercased email.
//!
//! Configuration, from the Worker's secrets or vars (secret first):
//!
//! | Name | Example |
//! |---|---|
//! | `ACCESS_TEAM_DOMAIN` | `myteam.cloudflareaccess.com` (`https://` is accepted) |
//! | `ACCESS_AUD` | the Access application's AUD tag |
//! | `ALLOWED_EMAILS` | `a@example.com,b@example.com` (case and spaces ignored) |
//!
//! Missing config fails closed (403). [`verify`] is pure, so it is tested without a runtime.

use base64::Engine;
use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use kit_api::AppError;
use rsa::{BigUint, Pkcs1v15Sign, RsaPublicKey};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use ts_rs::TS;

/// Request header Access adds with the user's JWT.
pub const JWT_HEADER: &str = "Cf-Access-Jwt-Assertion";
pub const ENV_TEAM_DOMAIN: &str = "ACCESS_TEAM_DOMAIN";
pub const ENV_AUD: &str = "ACCESS_AUD";
pub const ENV_ALLOWED_EMAILS: &str = "ALLOWED_EMAILS";

/// `GET /api/me`: the email Access authenticated. Apps that need more fields define their own.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[ts(export, export_to = "api/src/types/")]
pub struct Me {
    pub email: String,
}

/// A key of `https://<team>/cdn-cgi/access/certs`.
#[derive(Debug, Clone, Deserialize)]
pub struct Jwk {
    // Defaults: a non-RSA key in the set must not break parsing of the whole set.
    #[serde(default)]
    pub kid: String,
    #[serde(default)]
    pub kty: String,
    #[serde(default)]
    pub n: String,
    #[serde(default)]
    pub e: String,
}

#[derive(Debug, Deserialize)]
pub struct Jwks {
    pub keys: Vec<Jwk>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Config {
    /// Full team domain, e.g. `myteam.cloudflareaccess.com`.
    pub team_domain: String,
    pub aud: String,
    /// Lowercased emails.
    pub allowed: Vec<String>,
}

impl Config {
    /// `None` when a value is missing or the allowlist is empty: the caller fails closed.
    pub fn new(team_domain: &str, aud: &str, allowed_emails: &str) -> Option<Self> {
        let team_domain = team_domain
            .trim()
            .trim_start_matches("https://")
            .trim_end_matches('/');
        let aud = aud.trim();
        let allowed = parse_allowlist(allowed_emails);
        if team_domain.is_empty() || aud.is_empty() || allowed.is_empty() {
            return None;
        }
        Some(Self {
            team_domain: team_domain.to_string(),
            aud: aud.to_string(),
            allowed,
        })
    }

    /// From the Worker's secrets/vars ([`ENV_TEAM_DOMAIN`], [`ENV_AUD`], [`ENV_ALLOWED_EMAILS`]).
    pub fn from_env(env: &worker::Env) -> Option<Self> {
        Self::new(
            &env_str(env, ENV_TEAM_DOMAIN),
            &env_str(env, ENV_AUD),
            &env_str(env, ENV_ALLOWED_EMAILS),
        )
    }

    pub fn issuer(&self) -> String {
        format!("https://{}", self.team_domain)
    }

    pub fn certs_url(&self) -> String {
        format!("{}/cdn-cgi/access/certs", self.issuer())
    }
}

/// Comma-separated emails → trimmed, lowercased, without empties.
pub fn parse_allowlist(s: &str) -> Vec<String> {
    s.split(',')
        .map(|e| e.trim().to_lowercase())
        .filter(|e| !e.is_empty())
        .collect()
}

/// A secret, else a var, else empty.
pub fn env_str(env: &worker::Env, name: &str) -> String {
    env.secret(name)
        .map(|v| v.to_string())
        .or_else(|_| env.var(name).map(|v| v.to_string()))
        .unwrap_or_default()
}

/// Why a request is refused. Every variant is a 403 ([`AuthError::to_app_error`]).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum AuthError {
    /// Team domain, AUD or allowlist missing.
    NotConfigured,
    /// No `Cf-Access-Jwt-Assertion` header.
    MissingToken,
    Malformed,
    /// The token's `kid` is not in the key set: refetch the certs once and retry.
    UnknownKey,
    BadSignature,
    WrongIssuer,
    WrongAudience,
    Expired,
    EmailNotAllowed,
}

impl AuthError {
    /// What the client sees. Token problems share one message: no hints for a forger.
    pub fn message(&self) -> &'static str {
        match self {
            Self::NotConfigured => "access not configured",
            Self::MissingToken => "missing access token",
            Self::EmailNotAllowed => "email not allowed",
            _ => "invalid access token",
        }
    }

    /// 403 `{error: message}`.
    pub fn to_app_error(self) -> AppError {
        AppError::forbidden(self.message())
    }
}

impl From<AuthError> for AppError {
    fn from(e: AuthError) -> Self {
        e.to_app_error()
    }
}

#[derive(Deserialize)]
struct Header {
    alg: String,
    kid: Option<String>,
}

#[derive(Deserialize)]
#[serde(untagged)]
enum Aud {
    One(String),
    Many(Vec<String>),
}

#[derive(Deserialize)]
struct Claims {
    iss: Option<String>,
    aud: Option<Aud>,
    exp: Option<f64>,
    nbf: Option<f64>,
    email: Option<String>,
}

/// Leeway for clock skew between Access and the Worker.
pub const LEEWAY_SECS: f64 = 60.0;

/// Verifies an Access JWT at `now_secs` (Unix seconds) and returns its lowercased email.
pub fn verify(token: &str, keys: &[Jwk], cfg: &Config, now_secs: f64) -> Result<String, AuthError> {
    let mut parts = token.split('.');
    let (Some(h64), Some(c64), Some(s64), None) =
        (parts.next(), parts.next(), parts.next(), parts.next())
    else {
        return Err(AuthError::Malformed);
    };
    let header: Header = decode_json(h64)?;
    if header.alg != "RS256" {
        return Err(AuthError::Malformed);
    }
    let kid = header.kid.ok_or(AuthError::Malformed)?;
    let jwk = keys
        .iter()
        .find(|k| k.kid == kid && k.kty == "RSA")
        .ok_or(AuthError::UnknownKey)?;
    let key = RsaPublicKey::new(
        BigUint::from_bytes_be(&b64(&jwk.n)?),
        BigUint::from_bytes_be(&b64(&jwk.e)?),
    )
    .map_err(|_| AuthError::BadSignature)?;
    let signature = b64(s64)?;
    let digest = Sha256::digest(format!("{h64}.{c64}").as_bytes());
    key.verify(Pkcs1v15Sign::new::<Sha256>(), &digest, &signature)
        .map_err(|_| AuthError::BadSignature)?;

    let claims: Claims = decode_json(c64)?;
    if claims.iss.as_deref() != Some(cfg.issuer().as_str()) {
        return Err(AuthError::WrongIssuer);
    }
    let aud_ok = match &claims.aud {
        Some(Aud::One(a)) => *a == cfg.aud,
        Some(Aud::Many(v)) => v.contains(&cfg.aud),
        None => false,
    };
    if !aud_ok {
        return Err(AuthError::WrongAudience);
    }
    match claims.exp {
        Some(exp) if now_secs <= exp + LEEWAY_SECS => {}
        _ => return Err(AuthError::Expired),
    }
    if claims.nbf.is_some_and(|nbf| now_secs + LEEWAY_SECS < nbf) {
        return Err(AuthError::Expired);
    }
    claims
        .email
        .map(|e| e.trim().to_lowercase())
        .filter(|e| cfg.allowed.contains(e))
        .ok_or(AuthError::EmailNotAllowed)
}

fn b64(s: &str) -> Result<Vec<u8>, AuthError> {
    URL_SAFE_NO_PAD
        .decode(s.trim_end_matches('='))
        .map_err(|_| AuthError::Malformed)
}

fn decode_json<T: for<'de> Deserialize<'de>>(s: &str) -> Result<T, AuthError> {
    serde_json::from_slice(&b64(s)?).map_err(|_| AuthError::Malformed)
}

// ---- Runtime: certs cache and the `/api/*` gate. ----

/// The certs rotate rarely; Access keeps the old key valid for a while after rotating.
const JWKS_TTL_MS: f64 = 10.0 * 60.0 * 1000.0;

struct CachedKeys {
    url: String,
    fetched_ms: f64,
    keys: Vec<Jwk>,
}

thread_local! {
    // Per-isolate cache. Requests interleave at `.await` points: never hold a borrow across one.
    static JWKS: std::cell::RefCell<Option<CachedKeys>> = const { std::cell::RefCell::new(None) };
}

fn cached_keys(url: &str, now_ms: f64) -> Option<Vec<Jwk>> {
    JWKS.with(|c| {
        c.borrow()
            .as_ref()
            .filter(|k| k.url == url && now_ms - k.fetched_ms < JWKS_TTL_MS)
            .map(|k| k.keys.clone())
    })
}

/// Fetches and caches the team's certs; on failure, logs and returns the 502.
async fn fetch_keys(url: &str, now_ms: f64) -> Result<Vec<Jwk>, AppError> {
    let fetched = async {
        let mut resp = worker::Fetch::Url(url.parse()?).send().await?;
        if resp.status_code() != 200 {
            return Err(worker::Error::RustError(format!(
                "HTTP {}",
                resp.status_code()
            )));
        }
        Ok(resp.json::<Jwks>().await?.keys)
    };
    let keys = fetched.await.map_err(|e| {
        worker::console_error!("access certs {url}: {e}");
        AppError::status(502, "access certs unavailable")
    })?;
    JWKS.with(|c| {
        *c.borrow_mut() = Some(CachedKeys {
            url: url.to_string(),
            fetched_ms: now_ms,
            keys: keys.clone(),
        })
    });
    Ok(keys)
}

/// The `/api/*` gate: the authenticated, lowercased email (the author of every write), or the
/// error to answer with: 403 for any auth failure ([`AuthError`]), 502 if the certs cannot be
/// fetched.
///
/// ```ignore
/// let email = match kit_access::authenticate(&req, &env).await {
///     Ok(email) => email,
///     Err(e) => return e.into_response(),
/// };
/// ```
pub async fn authenticate(req: &worker::Request, env: &worker::Env) -> Result<String, AppError> {
    let cfg = Config::from_env(env).ok_or(AuthError::NotConfigured)?;
    let token = match req.headers().get(JWT_HEADER) {
        Ok(Some(t)) if !t.is_empty() => t,
        _ => return Err(AuthError::MissingToken.into()),
    };
    let now_ms = worker::Date::now().as_millis() as f64;
    let url = cfg.certs_url();
    let (mut keys, mut fresh) = match cached_keys(&url, now_ms) {
        Some(k) => (k, false),
        None => (fetch_keys(&url, now_ms).await?, true),
    };
    loop {
        match verify(&token, &keys, &cfg, now_ms / 1000.0) {
            Ok(email) => return Ok(email),
            // A rotated key: refetch once (only if the cache was not just filled).
            Err(AuthError::UnknownKey) if !fresh => {
                fresh = true;
                keys = fetch_keys(&url, now_ms).await?;
            }
            Err(e) => return Err(e.into()),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use kit_api::ApiError;
    use rsa::RsaPrivateKey;
    use rsa::traits::PublicKeyParts;
    use serde_json::json;
    use std::sync::OnceLock;

    const TEAM: &str = "team.cloudflareaccess.com";
    const AUD: &str = "aud-app";
    const NOW: f64 = 1_800_000_000.0;

    fn keypair(n: usize) -> &'static RsaPrivateKey {
        static KEYS: OnceLock<Vec<RsaPrivateKey>> = OnceLock::new();
        let keys = KEYS.get_or_init(|| {
            let mut rng = rand::thread_rng();
            (0..2)
                .map(|_| RsaPrivateKey::new(&mut rng, 1024).expect("test key"))
                .collect()
        });
        &keys[n]
    }

    fn jwk(kid: &str, key: &RsaPrivateKey) -> Jwk {
        let public = key.to_public_key();
        Jwk {
            kid: kid.into(),
            kty: "RSA".into(),
            n: URL_SAFE_NO_PAD.encode(public.n().to_bytes_be()),
            e: URL_SAFE_NO_PAD.encode(public.e().to_bytes_be()),
        }
    }

    fn sign(kid: &str, key: &RsaPrivateKey, claims: serde_json::Value) -> String {
        let h = URL_SAFE_NO_PAD.encode(json!({"alg": "RS256", "kid": kid}).to_string());
        let c = URL_SAFE_NO_PAD.encode(claims.to_string());
        let digest = Sha256::digest(format!("{h}.{c}").as_bytes());
        let sig = key
            .sign(Pkcs1v15Sign::new::<Sha256>(), &digest)
            .expect("sign");
        format!("{h}.{c}.{}", URL_SAFE_NO_PAD.encode(sig))
    }

    fn claims(email: &str) -> serde_json::Value {
        json!({
            "iss": format!("https://{TEAM}"),
            "aud": [AUD],
            "exp": NOW + 3600.0,
            "iat": NOW - 10.0,
            "email": email,
        })
    }

    fn cfg() -> Config {
        Config::new(TEAM, AUD, " Owner@Example.com , other@example.com,").expect("config")
    }

    fn keys() -> Vec<Jwk> {
        vec![jwk("k1", keypair(0))]
    }

    /// The status and body the client would get.
    fn answer(r: Result<String, AuthError>) -> (u16, ApiError) {
        AppError::from(r.expect_err("must fail")).to_api_error()
    }

    #[test]
    fn valid_token_returns_lowercased_email() {
        let t = sign("k1", keypair(0), claims("OWNER@example.com"));
        assert_eq!(
            verify(&t, &keys(), &cfg(), NOW),
            Ok("owner@example.com".into())
        );
    }

    #[test]
    fn aud_as_string_is_accepted() {
        let mut c = claims("owner@example.com");
        c["aud"] = json!(AUD);
        let t = sign("k1", keypair(0), c);
        assert!(verify(&t, &keys(), &cfg(), NOW).is_ok());
    }

    #[test]
    fn signature_by_another_key_is_rejected() {
        let t = sign("k1", keypair(1), claims("owner@example.com"));
        assert_eq!(
            verify(&t, &keys(), &cfg(), NOW),
            Err(AuthError::BadSignature)
        );
    }

    #[test]
    fn tampered_claims_are_rejected() {
        let t = sign("k1", keypair(0), claims("intruder@example.com"));
        let mut parts: Vec<&str> = t.split('.').collect();
        let forged = URL_SAFE_NO_PAD.encode(claims("owner@example.com").to_string());
        parts[1] = &forged;
        assert_eq!(
            verify(&parts.join("."), &keys(), &cfg(), NOW),
            Err(AuthError::BadSignature)
        );
    }

    #[test]
    fn other_audience_is_rejected_with_403() {
        let mut c = claims("owner@example.com");
        c["aud"] = json!(["aud-other-app"]);
        let t = sign("k1", keypair(0), c);
        let r = verify(&t, &keys(), &cfg(), NOW);
        assert_eq!(r, Err(AuthError::WrongAudience));
        assert_eq!(
            answer(r),
            (
                403,
                ApiError {
                    error: "invalid access token".into()
                }
            )
        );
        let mut c = claims("owner@example.com");
        c.as_object_mut().map(|o| o.remove("aud"));
        let t = sign("k1", keypair(0), c);
        assert_eq!(
            verify(&t, &keys(), &cfg(), NOW),
            Err(AuthError::WrongAudience)
        );
    }

    #[test]
    fn other_issuer_is_rejected() {
        let mut c = claims("owner@example.com");
        c["iss"] = json!("https://evil.cloudflareaccess.com");
        let t = sign("k1", keypair(0), c);
        assert_eq!(
            verify(&t, &keys(), &cfg(), NOW),
            Err(AuthError::WrongIssuer)
        );
    }

    #[test]
    fn expired_token_is_rejected_with_403() {
        let mut c = claims("owner@example.com");
        c["exp"] = json!(NOW - 120.0);
        let t = sign("k1", keypair(0), c);
        let r = verify(&t, &keys(), &cfg(), NOW);
        assert_eq!(r, Err(AuthError::Expired));
        assert_eq!(answer(r).0, 403);
        let mut c = claims("owner@example.com");
        c.as_object_mut().map(|o| o.remove("exp"));
        let t = sign("k1", keypair(0), c);
        assert_eq!(verify(&t, &keys(), &cfg(), NOW), Err(AuthError::Expired));
    }

    #[test]
    fn clock_skew_within_leeway_is_accepted() {
        let mut c = claims("owner@example.com");
        c["exp"] = json!(NOW - LEEWAY_SECS + 1.0);
        c["nbf"] = json!(NOW + LEEWAY_SECS - 1.0);
        let t = sign("k1", keypair(0), c);
        assert!(verify(&t, &keys(), &cfg(), NOW).is_ok());
        let mut c = claims("owner@example.com");
        c["nbf"] = json!(NOW + LEEWAY_SECS + 1.0);
        let t = sign("k1", keypair(0), c);
        assert_eq!(verify(&t, &keys(), &cfg(), NOW), Err(AuthError::Expired));
    }

    #[test]
    fn email_outside_allowlist_is_rejected_with_403() {
        let t = sign("k1", keypair(0), claims("intruder@example.com"));
        let r = verify(&t, &keys(), &cfg(), NOW);
        assert_eq!(r, Err(AuthError::EmailNotAllowed));
        assert_eq!(
            answer(r),
            (
                403,
                ApiError {
                    error: "email not allowed".into()
                }
            )
        );
        let mut c = claims("x");
        c.as_object_mut().map(|o| o.remove("email"));
        let t = sign("k1", keypair(0), c);
        assert_eq!(
            verify(&t, &keys(), &cfg(), NOW),
            Err(AuthError::EmailNotAllowed)
        );
    }

    #[test]
    fn non_rsa_keys_in_the_set_are_ignored() -> Result<(), serde_json::Error> {
        let k = &keys()[0];
        let set: Jwks = serde_json::from_value(json!({"keys": [
            {"kid": "ec", "kty": "EC", "crv": "P-256", "x": "AA", "y": "AA"},
            {"kid": k.kid, "kty": k.kty, "n": k.n, "e": k.e},
        ]}))?;
        let t = sign("k1", keypair(0), claims("owner@example.com"));
        assert!(verify(&t, &set.keys, &cfg(), NOW).is_ok());
        Ok(())
    }

    #[test]
    fn unknown_kid_asks_for_refetch() {
        let t = sign("k2", keypair(0), claims("owner@example.com"));
        assert_eq!(verify(&t, &keys(), &cfg(), NOW), Err(AuthError::UnknownKey));
    }

    #[test]
    fn invalid_jwt_is_malformed_with_403() {
        for t in ["", "a.b", "a.b.c.d", "!!.??.**", "not-a-jwt"] {
            let r = verify(t, &keys(), &cfg(), NOW);
            assert_eq!(r, Err(AuthError::Malformed), "{t}");
            assert_eq!(
                answer(r),
                (
                    403,
                    ApiError {
                        error: "invalid access token".into()
                    }
                )
            );
        }
        let c = URL_SAFE_NO_PAD.encode(claims("owner@example.com").to_string());
        for header in [
            r#"{"alg":"none","kid":"k1"}"#,
            r#"{"alg":"HS256","kid":"k1"}"#,
            r#"{"alg":"RS256"}"#,
        ] {
            let h = URL_SAFE_NO_PAD.encode(header);
            assert_eq!(
                verify(&format!("{h}.{c}."), &keys(), &cfg(), NOW),
                Err(AuthError::Malformed),
                "{header}"
            );
        }
    }

    #[test]
    fn missing_config_fails_closed_with_403() {
        assert!(Config::new("", AUD, "a@b.c").is_none());
        assert!(Config::new(TEAM, " ", "a@b.c").is_none());
        assert!(Config::new(TEAM, AUD, " , ").is_none());
        let c = Config::new(&format!(" https://{TEAM}/ "), AUD, "a@b.c").expect("config");
        assert_eq!(c.issuer(), format!("https://{TEAM}"));
        assert_eq!(
            c.certs_url(),
            format!("https://{TEAM}/cdn-cgi/access/certs")
        );
        assert_eq!(
            AppError::from(AuthError::NotConfigured).to_api_error(),
            (
                403,
                ApiError {
                    error: "access not configured".into()
                }
            )
        );
        assert_eq!(
            AppError::from(AuthError::MissingToken).to_api_error(),
            (
                403,
                ApiError {
                    error: "missing access token".into()
                }
            )
        );
    }

    #[test]
    fn me_serializes_as_email() {
        let me = Me {
            email: "a@b.c".into(),
        };
        assert_eq!(serde_json::to_string(&me).unwrap(), r#"{"email":"a@b.c"}"#);
    }
}
