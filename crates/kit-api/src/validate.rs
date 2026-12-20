//! Input validation for DTOs. Each function returns `Err(message)` naming the field; a handler
//! answers it as 400 with `.map_err(AppError::bad_request)`.
//!
//! Decimals arrive as JSON numbers (`f64`): the UI parses the es-CO text (`1.234,5`) before
//! sending. COP amounts are integers and do not go through here.

/// Trimmed; empty → `None`; longer than `max` characters → error.
pub fn clean_text(field: &str, v: Option<String>, max: usize) -> Result<Option<String>, String> {
    match v.map(|s| s.trim().to_string()) {
        Some(s) if s.chars().count() > max => Err(format!("{field}: at most {max} characters")),
        Some(s) if s.is_empty() => Ok(None),
        other => Ok(other),
    }
}

/// Like [`clean_text`], but empty is an error.
pub fn required_text(field: &str, v: String, max: usize) -> Result<String, String> {
    clean_text(field, Some(v), max)?.ok_or_else(|| format!("{field} is required"))
}

/// A finite number in `[min, max]`.
pub fn decimal_in_range(field: &str, v: f64, min: f64, max: f64) -> Result<f64, String> {
    if v.is_finite() && (min..=max).contains(&v) {
        Ok(v)
    } else {
        Err(format!("{field} must be a number between {min} and {max}"))
    }
}

/// Absent, or a finite number > 0 and ≤ `max`.
pub fn positive(field: &str, v: Option<f64>, max: f64) -> Result<Option<f64>, String> {
    match v {
        Some(x) if !x.is_finite() || x <= 0.0 || x > max => {
            Err(format!("{field} must be greater than 0 and at most {max}"))
        }
        other => Ok(other),
    }
}

/// Absent, or a finite number ≥ 0 and ≤ `max`.
pub fn non_negative(field: &str, v: Option<f64>, max: f64) -> Result<Option<f64>, String> {
    match v {
        Some(x) => decimal_in_range(field, x, 0.0, max).map(Some),
        None => Ok(None),
    }
}

/// `v` rounded to `decimals` places, to drop float noise (`0.1 + 0.2` → `0.3`) before storing or
/// showing a sum.
pub fn round_decimals(v: f64, decimals: u8) -> f64 {
    let f = 10f64.powi(i32::from(decimals));
    (v * f).round() / f
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn text() {
        assert_eq!(
            clean_text("note", Some("  hola ".into()), 10),
            Ok(Some("hola".into()))
        );
        assert_eq!(clean_text("note", Some("   ".into()), 10), Ok(None));
        assert_eq!(clean_text("note", None, 10), Ok(None));
        // Counts characters, not bytes.
        assert!(clean_text("note", Some("ñññ".into()), 3).is_ok());
        assert_eq!(
            clean_text("note", Some("abcd".into()), 3),
            Err("note: at most 3 characters".into())
        );
        assert_eq!(
            required_text("name", " ".into(), 10),
            Err("name is required".into())
        );
        assert_eq!(
            required_text("name", " Toby ".into(), 10),
            Ok("Toby".into())
        );
    }

    #[test]
    fn decimals() {
        assert_eq!(decimal_in_range("rate", 0.5, 0.0, 1.0), Ok(0.5));
        assert_eq!(decimal_in_range("rate", 1.0, 0.0, 1.0), Ok(1.0));
        for bad in [-0.1, 1.1, f64::NAN, f64::INFINITY] {
            assert!(decimal_in_range("rate", bad, 0.0, 1.0).is_err(), "{bad}");
        }
        assert_eq!(positive("qty", Some(2.5), 10.0), Ok(Some(2.5)));
        assert_eq!(positive("qty", None, 10.0), Ok(None));
        for bad in [0.0, -1.0, 10.5, f64::NAN, f64::NEG_INFINITY] {
            let err = positive("qty", Some(bad), 10.0).unwrap_err();
            assert_eq!(err, "qty must be greater than 0 and at most 10");
        }
        assert_eq!(non_negative("qty", Some(0.0), 10.0), Ok(Some(0.0)));
        assert!(non_negative("qty", Some(-0.5), 10.0).is_err());
        assert_eq!(non_negative("qty", None, 10.0), Ok(None));
    }

    #[test]
    fn rounding_drops_float_noise() {
        assert_eq!(round_decimals(0.1 + 0.2, 6), 0.3);
        assert_eq!(round_decimals(2.345, 2), 2.35);
        assert_eq!(round_decimals(-1.005, 0), -1.0);
    }
}
