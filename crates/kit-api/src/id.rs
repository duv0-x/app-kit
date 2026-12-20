//! Ids: UUID v4 text from the runtime's `crypto.randomUUID()` (no `getrandom` in the Wasm build).

use worker::js_sys;
use worker::wasm_bindgen::JsCast;

use crate::AppError;

/// A new UUID v4 (`xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx`). Only works inside the Workers runtime.
pub fn new_id() -> Result<String, AppError> {
    let crypto = js_sys::Reflect::get(&js_sys::global(), &"crypto".into())?;
    let f: js_sys::Function = js_sys::Reflect::get(&crypto, &"randomUUID".into())?
        .dyn_into()
        .map_err(|_| AppError::internal("crypto.randomUUID is not a function"))?;
    f.call0(&crypto)?
        .as_string()
        .ok_or_else(|| AppError::internal("randomUUID returned no string"))
}

/// A canonical lowercase UUID (what [`new_id`] returns): to reject a malformed `:id` early.
pub fn is_uuid(s: &str) -> bool {
    let b = s.as_bytes();
    b.len() == 36
        && b.iter().enumerate().all(|(i, c)| match i {
            8 | 13 | 18 | 23 => *c == b'-',
            _ => c.is_ascii_digit() || (b'a'..=b'f').contains(c),
        })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn uuid_shape() {
        assert!(is_uuid("0b6f2c1e-8d1a-4c3b-9f00-1a2b3c4d5e6f"));
        assert!(!is_uuid("0B6F2C1E-8D1A-4C3B-9F00-1A2B3C4D5E6F"));
        assert!(!is_uuid("0b6f2c1e8d1a4c3b9f001a2b3c4d5e6f"));
        assert!(!is_uuid("0b6f2c1e-8d1a-4c3b-9f00-1a2b3c4d5e6"));
        assert!(!is_uuid("0b6f2c1e-8d1a-4c3b-9f00-1a2b3c4d5e6g"));
        assert!(!is_uuid(""));
    }
}
