//! A PATCH field that can be cleared.
//!
//! ```ignore
//! #[derive(Deserialize, TS)]
//! #[ts(export)]
//! pub struct ThingPatch {
//!     #[ts(optional)]
//!     pub name: Option<String>,            // absent → keep; cannot be cleared
//!     #[serde(default)]                     // required: absent → Keep
//!     #[ts(as = "Option<String>", optional = nullable)]
//!     pub note: Patch<String>,              // absent → keep, null → clear, value → set
//! }
//! ```
//!
//! In TypeScript, that `note` is `note?: string | null`.

use serde::{Deserialize, Deserializer};

/// Absent → `Keep` (the field needs `#[serde(default)]`), `null` → `Clear`, a value → `Set`.
#[derive(Debug, Default, Clone, PartialEq)]
pub enum Patch<T> {
    #[default]
    Keep,
    Clear,
    Set(T),
}

impl<T> Patch<T> {
    /// The new value of a field whose current value is `current`.
    pub fn apply(self, current: Option<T>) -> Option<T> {
        match self {
            Self::Keep => current,
            Self::Clear => None,
            Self::Set(v) => Some(v),
        }
    }

    pub fn is_keep(&self) -> bool {
        matches!(self, Self::Keep)
    }

    pub fn map<U>(self, f: impl FnOnce(T) -> U) -> Patch<U> {
        match self {
            Self::Keep => Patch::Keep,
            Self::Clear => Patch::Clear,
            Self::Set(v) => Patch::Set(f(v)),
        }
    }
}

impl<'de, T: Deserialize<'de>> Deserialize<'de> for Patch<T> {
    fn deserialize<D: Deserializer<'de>>(d: D) -> Result<Self, D::Error> {
        Ok(match Option::<T>::deserialize(d)? {
            None => Self::Clear,
            Some(v) => Self::Set(v),
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[derive(Debug, Deserialize)]
    struct P {
        #[serde(default)]
        note: Patch<String>,
        #[serde(default)]
        amount: Patch<f64>,
    }

    #[test]
    fn absent_null_and_value() {
        let p: P = serde_json::from_str(r#"{"note":null,"amount":2.5}"#).unwrap();
        assert_eq!(p.note, Patch::Clear);
        assert_eq!(p.amount, Patch::Set(2.5));
        let p: P = serde_json::from_str("{}").unwrap();
        assert!(p.note.is_keep() && p.amount.is_keep());
    }

    #[test]
    fn wrong_type_is_an_error() {
        assert!(serde_json::from_str::<P>(r#"{"amount":"x"}"#).is_err());
    }

    #[test]
    fn apply_and_map() {
        assert_eq!(Patch::Keep.apply(Some(1)), Some(1));
        assert_eq!(Patch::Clear.apply(Some(1)), None);
        assert_eq!(Patch::Set(2).apply(Some(1)), Some(2));
        assert_eq!(Patch::Set(2).apply(None), Some(2));
        assert_eq!(Patch::Set(" a ").map(str::trim), Patch::Set("a"));
        assert_eq!(Patch::<i32>::Clear.map(|v| v + 1), Patch::Clear);
    }
}
