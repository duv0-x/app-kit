//! Errors of an API handler. Every 4xx/5xx response is JSON `{"error": string}` ([`ApiError`]).
//! Internal errors are logged and answered as a bare `internal error` 500: their detail never
//! reaches the client.

use serde::Serialize;
use ts_rs::TS;
use worker::Response;
use worker::wasm_bindgen::JsValue;

/// Body of every 4xx/5xx response.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[ts(export, export_to = "api/src/types/")]
pub struct ApiError {
    pub error: String,
}

/// What a handler fails with. `?` turns `worker::Error` and `JsValue` into `Internal`.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum AppError {
    /// A 4xx/5xx whose message the client sees.
    Status(u16, String),
    /// Logged; the client sees `internal error` with 500.
    Internal(String),
}

/// What an `/api/*` handler returns; [`finish`] turns it into the response.
pub type AppResult = Result<Response, AppError>;

/// Message of every `Internal` error, as the client sees it.
pub const INTERNAL_MESSAGE: &str = "internal error";

impl AppError {
    pub fn status(code: u16, msg: impl Into<String>) -> Self {
        Self::Status(code, msg.into())
    }

    /// 400: invalid input. Validation errors (`Result<_, String>`) map here.
    pub fn bad_request(msg: impl Into<String>) -> Self {
        Self::status(400, msg)
    }

    pub fn unauthorized(msg: impl Into<String>) -> Self {
        Self::status(401, msg)
    }

    pub fn forbidden(msg: impl Into<String>) -> Self {
        Self::status(403, msg)
    }

    /// 404 `<what> not found`.
    pub fn not_found(what: &str) -> Self {
        Self::status(404, format!("{what} not found"))
    }

    pub fn conflict(msg: impl Into<String>) -> Self {
        Self::status(409, msg)
    }

    pub fn internal(detail: impl Into<String>) -> Self {
        Self::Internal(detail.into())
    }

    /// HTTP status and the body the client gets. A `Status` outside 400–599 becomes 500.
    pub fn to_api_error(&self) -> (u16, ApiError) {
        match self {
            Self::Status(code, msg) if (400..=599).contains(code) => {
                (*code, ApiError { error: msg.clone() })
            }
            _ => (
                500,
                ApiError {
                    error: INTERNAL_MESSAGE.into(),
                },
            ),
        }
    }

    /// The JSON response; logs internal errors (and out-of-range statuses) first.
    pub fn into_response(self) -> worker::Result<Response> {
        match &self {
            Self::Internal(detail) => worker::console_error!("api error: {detail}"),
            Self::Status(code, msg) if !(400..=599).contains(code) => {
                worker::console_error!("api error: status {code} is not an error: {msg}")
            }
            Self::Status(..) => {}
        }
        let (code, body) = self.to_api_error();
        Ok(Response::from_json(&body)?.with_status(code))
    }
}

impl std::fmt::Display for AppError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::Status(code, msg) => write!(f, "{code}: {msg}"),
            Self::Internal(detail) => write!(f, "internal: {detail}"),
        }
    }
}

impl std::error::Error for AppError {}

impl From<worker::Error> for AppError {
    fn from(e: worker::Error) -> Self {
        Self::Internal(e.to_string())
    }
}

impl From<JsValue> for AppError {
    fn from(e: JsValue) -> Self {
        Self::Internal(worker::Error::from(e).to_string())
    }
}

impl From<serde_json::Error> for AppError {
    fn from(e: serde_json::Error) -> Self {
        Self::Internal(e.to_string())
    }
}

/// `{error: msg}` with `status`.
pub fn json_error(msg: &str, status: u16) -> worker::Result<Response> {
    AppError::status(status, msg).into_response()
}

/// Turns a handler result into the response, for `Router::*_async`:
///
/// ```ignore
/// async fn get_thing(req: Request, ctx: RouteContext<Session>) -> worker::Result<Response> {
///     kit_api::finish(get_thing_impl(req, ctx).await)
/// }
/// ```
pub fn finish(r: AppResult) -> worker::Result<Response> {
    r.or_else(AppError::into_response)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn api_error_is_error_string_json() {
        let e = ApiError {
            error: "not found".into(),
        };
        assert_eq!(
            serde_json::to_string(&e).unwrap(),
            r#"{"error":"not found"}"#
        );
    }

    #[test]
    fn statuses_and_messages() {
        let cases = [
            (
                AppError::bad_request("name is required"),
                400,
                "name is required",
            ),
            (AppError::unauthorized("login"), 401, "login"),
            (
                AppError::forbidden("email not allowed"),
                403,
                "email not allowed",
            ),
            (
                AppError::not_found("medication"),
                404,
                "medication not found",
            ),
            (AppError::conflict("already paid"), 409, "already paid"),
            (AppError::status(502, "upstream"), 502, "upstream"),
        ];
        for (err, code, msg) in cases {
            assert_eq!(err.to_api_error(), (code, ApiError { error: msg.into() }));
        }
    }

    #[test]
    fn internal_detail_is_not_leaked() {
        let (code, body) = AppError::internal("D1_ERROR: no such table: secrets").to_api_error();
        assert_eq!((code, body.error.as_str()), (500, INTERNAL_MESSAGE));
        let (code, body) = AppError::from(worker::Error::RustError("boom".into())).to_api_error();
        assert_eq!((code, body.error.as_str()), (500, INTERNAL_MESSAGE));
    }

    #[test]
    fn non_error_status_becomes_500() {
        for code in [0, 200, 302, 600] {
            assert_eq!(AppError::status(code, "x").to_api_error().0, 500);
        }
    }
}
