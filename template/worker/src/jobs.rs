//! The pushes the cron sends: pure, so the rules live here with their tests.
//!
//! A job is sent once per `(kind, ref)` (`push_log`), so generating the same job every minute is
//! safe. Use windows that tolerate a missed minute (e.g. `09:00 ≤ local < 09:15`) and put the
//! date in the `ref` (`<id>@<YYYY-MM-DD>`): the log is pruned after 30 days.
//!
//! ```ignore
//! use chrono::Timelike; // `clock.local` is a chrono `NaiveDateTime` in Bogotá time
//! use kit_push::{Audience, PushJob};
//! if clock.local.hour() == 9 && clock.local.minute() < 15 {
//!     jobs.push(PushJob::new("daily", clock.today_str(), Audience::All, "Hoy", "…", "/"));
//! }
//! ```

use kit_api::Clock;
use kit_push::PushJob;

/// The jobs due at `clock` (the minute the cron was scheduled). None yet.
pub fn due(_clock: &Clock) -> Vec<PushJob> {
    Vec::new()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn nothing_is_due_yet() {
        // 2026-12-20 09:00 in Bogotá (UTC−5).
        let clock = Clock::from_ms(1_797_775_200_000).unwrap();
        assert!(due(&clock).is_empty());
    }
}
