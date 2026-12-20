//! Clock: UTC instants ⇄ local wall time in America/Bogota, a fixed UTC−5 with no DST.
//!
//! - Instants are stored as UTC ISO-8601 with milliseconds (`2026-12-19T13:05:00.000Z`): fixed
//!   width, so they sort and compare as text.
//! - Local dates are `YYYY-MM-DD`, months `YYYY-MM` (`ym`), times `HH:MM`. Parsing is strict:
//!   the text must be exactly what we would format.
//!
//! shortcut: constant −05:00 offset; if an app ever needs a DST zone, switch to `chrono-tz`.

use chrono::{DateTime, Datelike, Duration, NaiveDate, NaiveDateTime, NaiveTime};

use crate::AppError;

/// America/Bogota.
pub const UTC_OFFSET_HOURS: i64 = -5;

const DATE_FMT: &str = "%Y-%m-%d";
const TIME_FMT: &str = "%H:%M";

/// Dates a request may name. Outside them, date arithmetic can overflow (a chrono panic, which
/// takes down the isolate) and a 5-digit year no longer sorts as text.
pub fn sane_date(d: NaiveDate) -> bool {
    (1900..=2999).contains(&d.year())
}

/// Strict `YYYY-MM-DD`, years 1900–2999.
pub fn parse_date(s: &str) -> Option<NaiveDate> {
    NaiveDate::parse_from_str(s, DATE_FMT)
        .ok()
        .filter(|d| sane_date(*d) && fmt_date(*d) == s)
}

pub fn fmt_date(d: NaiveDate) -> String {
    d.format(DATE_FMT).to_string()
}

/// Strict `HH:MM` (24 h).
pub fn parse_hhmm(s: &str) -> Option<NaiveTime> {
    NaiveTime::parse_from_str(s, TIME_FMT)
        .ok()
        .filter(|t| t.format(TIME_FMT).to_string() == s)
}

pub fn fmt_hhmm(t: NaiveTime) -> String {
    t.format(TIME_FMT).to_string()
}

/// Strict `YYYY-MM` → the first day of that month (years 1900–2999).
pub fn parse_ym(s: &str) -> Option<NaiveDate> {
    let (y, m) = s.split_once('-')?;
    if y.len() != 4 || m.len() != 2 || !(y.bytes().chain(m.bytes())).all(|c| c.is_ascii_digit()) {
        return None;
    }
    NaiveDate::from_ymd_opt(y.parse().ok()?, m.parse().ok()?, 1).filter(|d| sane_date(*d))
}

/// `YYYY-MM` of a date.
pub fn fmt_ym(d: NaiveDate) -> String {
    d.format("%Y-%m").to_string()
}

/// The month `n` months after (or before, if negative) the month of `d`, as its first day.
/// `None` outside years 1900–2999.
pub fn add_months(d: NaiveDate, n: i32) -> Option<NaiveDate> {
    let index = i64::from(d.year()) * 12 + i64::from(d.month0()) + i64::from(n);
    let year = i32::try_from(index.div_euclid(12)).ok()?;
    let month0 = u32::try_from(index.rem_euclid(12)).ok()?;
    NaiveDate::from_ymd_opt(year, month0 + 1, 1).filter(|d| sane_date(*d))
}

/// Days in the month of `d` (28–31). `None` outside years 1900–2999.
pub fn days_in_month(d: NaiveDate) -> Option<u32> {
    add_months(d, 1)?.pred_opt().map(|last| last.day())
}

/// Local wall time of a Unix instant in milliseconds.
pub fn local_from_ms(ms: i64) -> Option<NaiveDateTime> {
    DateTime::from_timestamp_millis(ms)?
        .naive_utc()
        .checked_add_signed(Duration::hours(UTC_OFFSET_HOURS))
}

/// Unix instant in milliseconds of a local wall time (the inverse of [`local_from_ms`]).
pub fn ms_from_local(local: NaiveDateTime) -> Option<i64> {
    local
        .checked_sub_signed(Duration::hours(UTC_OFFSET_HOURS))
        .map(|utc| utc.and_utc().timestamp_millis())
}

/// UTC ISO-8601 with milliseconds (`2026-12-19T13:05:00.000Z`).
pub fn utc_iso_from_ms(ms: i64) -> Option<String> {
    DateTime::from_timestamp_millis(ms).map(|d| fmt_utc(d.naive_utc()))
}

fn fmt_utc(dt: NaiveDateTime) -> String {
    dt.format("%Y-%m-%dT%H:%M:%S%.3fZ").to_string()
}

/// An ISO-8601 instant with any offset (`2026-12-19T08:05:00-05:00`, `…Z`) → UTC
/// `…%.3fZ`, the form stored and compared as text. The error names `field`.
pub fn utc_instant(field: &str, v: &str) -> Result<String, String> {
    DateTime::parse_from_rfc3339(v.trim())
        .ok()
        .filter(|d| sane_date(d.naive_utc().date()))
        .and_then(|d| utc_iso_from_ms(d.timestamp_millis()))
        .ok_or_else(|| format!("{field} must be an ISO-8601 instant with offset, years 1900–2999"))
}

/// `[start, end)` in UTC ISO-8601 of a local day, to filter instants stored as text.
pub fn local_day_utc_bounds(date: NaiveDate) -> Option<(String, String)> {
    let start = date
        .and_time(NaiveTime::MIN)
        .checked_sub_signed(Duration::hours(UTC_OFFSET_HOURS))?;
    let end = start.checked_add_signed(Duration::days(1))?;
    Some((fmt_utc(start), fmt_utc(end)))
}

/// `[start, end)` in UTC ISO-8601 of a local month (`d` is any day of it).
pub fn local_month_utc_bounds(d: NaiveDate) -> Option<(String, String)> {
    let first = d.with_day(1)?;
    let (start, _) = local_day_utc_bounds(first)?;
    let (end, _) = local_day_utc_bounds(add_months(first, 1)?)?;
    Some((start, end))
}

/// One reading of the clock, in both forms.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Clock {
    /// Unix ms.
    pub ms: i64,
    /// UTC ISO-8601 with milliseconds.
    pub utc_iso: String,
    /// Local wall time (America/Bogota).
    pub local: NaiveDateTime,
}

impl Clock {
    /// The runtime's current time (`Date.now()`). Only works inside the Workers runtime.
    pub fn now() -> Result<Self, AppError> {
        let ms = i64::try_from(worker::Date::now().as_millis()).unwrap_or(i64::MAX);
        Self::from_ms(ms).ok_or_else(|| AppError::internal("clock out of range"))
    }

    /// The clock at a Unix instant in ms (pure: for tests and the cron's scheduled time).
    pub fn from_ms(ms: i64) -> Option<Self> {
        Some(Self {
            ms,
            utc_iso: utc_iso_from_ms(ms)?,
            local: local_from_ms(ms)?,
        })
    }

    /// Local date.
    pub fn today(&self) -> NaiveDate {
        self.local.date()
    }

    /// Local date as `YYYY-MM-DD`.
    pub fn today_str(&self) -> String {
        fmt_date(self.today())
    }

    /// Local month as `YYYY-MM`.
    pub fn ym(&self) -> String {
        fmt_ym(self.today())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn d(s: &str) -> NaiveDate {
        parse_date(s).unwrap()
    }

    fn t(s: &str) -> NaiveDateTime {
        NaiveDateTime::parse_from_str(s, "%Y-%m-%dT%H:%M").unwrap()
    }

    #[test]
    fn clock_is_bogota() {
        // 2026-12-19T03:30:00Z is 22:30 of the previous day in Bogotá.
        let ms = 1_797_651_000_000;
        assert_eq!(
            utc_iso_from_ms(ms).as_deref(),
            Some("2026-12-19T03:30:00.000Z")
        );
        assert_eq!(local_from_ms(ms), Some(t("2026-12-18T22:30")));
        assert_eq!(ms_from_local(t("2026-12-18T22:30")), Some(ms));
        assert_eq!(
            local_day_utc_bounds(d("2026-12-19")),
            Some((
                "2026-12-19T05:00:00.000Z".to_string(),
                "2026-12-20T05:00:00.000Z".to_string()
            ))
        );
        let c = Clock::from_ms(ms).unwrap();
        assert_eq!(c.today_str(), "2026-12-18");
        assert_eq!(c.ym(), "2026-12");
        assert_eq!(c.utc_iso, "2026-12-19T03:30:00.000Z");
    }

    #[test]
    fn month_changes_at_local_midnight() {
        // 2027-01-01T04:59:59.999Z is still 31 Dec in Bogotá; one ms later it is January.
        let ms = 1_798_779_599_999;
        assert_eq!(Clock::from_ms(ms).unwrap().ym(), "2026-12");
        assert_eq!(Clock::from_ms(ms + 1).unwrap().ym(), "2027-01");
        assert_eq!(
            local_month_utc_bounds(d("2027-01-15")),
            Some((
                "2027-01-01T05:00:00.000Z".to_string(),
                "2027-02-01T05:00:00.000Z".to_string()
            ))
        );
    }

    #[test]
    fn parsing_is_strict() {
        assert_eq!(
            parse_date("2026-12-19"),
            NaiveDate::from_ymd_opt(2026, 12, 19)
        );
        for bad in [
            "2026-12-1",
            "2026-13-01",
            "2026-02-30",
            " 2026-12-19",
            "+2026-12-19",
            "1899-12-31",
            "3000-01-01",
        ] {
            assert!(parse_date(bad).is_none(), "{bad}");
        }
        assert!(parse_hhmm("08:05").is_some());
        for bad in ["8:05", "08:5", "24:00", "08:05:00"] {
            assert!(parse_hhmm(bad).is_none(), "{bad}");
        }
        assert_eq!(fmt_hhmm(parse_hhmm("23:59").unwrap()), "23:59");
    }

    #[test]
    fn ym_parse_format_and_arithmetic() {
        assert_eq!(parse_ym("2027-01"), Some(d("2027-01-01")));
        for bad in [
            "2027-1",
            "2027-13",
            "2027-00",
            "27-01",
            "2027-01-01",
            "2027/01",
            "+027-01",
            "1899-12",
        ] {
            assert!(parse_ym(bad).is_none(), "{bad}");
        }
        assert_eq!(fmt_ym(d("2026-12-31")), "2026-12");
        assert_eq!(add_months(d("2026-12-31"), 1), Some(d("2027-01-01")));
        assert_eq!(add_months(d("2027-01-15"), -1), Some(d("2026-12-01")));
        assert_eq!(add_months(d("2027-01-15"), -13), Some(d("2025-12-01")));
        assert_eq!(add_months(d("2999-12-01"), 1), None);
        assert_eq!(add_months(d("2026-06-01"), i32::MAX), None);
        assert_eq!(days_in_month(d("2027-02-10")), Some(28));
        assert_eq!(days_in_month(d("2028-02-10")), Some(29));
        assert_eq!(days_in_month(d("2026-11-30")), Some(30));
        assert_eq!(days_in_month(d("2026-12-01")), Some(31));
        assert_eq!(days_in_month(d("2999-12-01")), None);
    }

    #[test]
    fn instants_normalize_to_utc() {
        assert_eq!(
            utc_instant("at", "2026-12-19T08:05:00-05:00").as_deref(),
            Ok("2026-12-19T13:05:00.000Z")
        );
        assert_eq!(
            utc_instant("at", " 2026-12-19T13:05:00.5Z ").as_deref(),
            Ok("2026-12-19T13:05:00.500Z")
        );
        for bad in [
            "2026-12-19T08:05:00",
            "2026-12-19",
            "yesterday",
            "1800-01-01T00:00:00Z",
        ] {
            let err = utc_instant("occurred_at", bad).unwrap_err();
            assert!(err.starts_with("occurred_at "), "{bad}: {err}");
        }
    }

    #[test]
    fn extreme_instants_do_not_panic() {
        assert!(Clock::from_ms(i64::MAX).is_none());
        assert!(Clock::from_ms(i64::MIN).is_none());
        assert!(ms_from_local(NaiveDateTime::MAX).is_none());
        assert!(local_day_utc_bounds(NaiveDate::MAX).is_none());
    }
}
