//! API building blocks for a `workers-rs` app: [`AppError`] answered as JSON `{error}`,
//! [`Patch<T>`] for PATCH bodies, ids, the UTC ⇄ America/Bogota clock and input validation.
//!
//! No domain here: the app brings its routes, DTOs and rules. Nothing in this crate panics.

pub mod error;
pub mod id;
pub mod patch;
pub mod time;
pub mod validate;

pub use error::{ApiError, AppError, AppResult, finish, json_error};
pub use id::new_id;
pub use patch::Patch;
pub use time::Clock;
