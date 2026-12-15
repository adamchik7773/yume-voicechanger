//! Startup limits are enforced by the desktop host, even if Python or a driver hangs.
use std::time::{Duration, Instant};

#[derive(Debug, Clone, Copy, PartialEq, PartialOrd)]
enum Phase {
    Scan,
    Engine,
    Model,
    Audio,
}

pub struct Startup {
    phase: Phase,
    deadline: Instant,
    limit: Instant,
}

impl Startup {
    pub fn new(now: Instant, scan: bool, model: bool) -> Self {
        Self {
            phase: if scan { Phase::Scan } else { Phase::Engine },
            deadline: now + Duration::from_secs(if model { 20 } else { 10 }),
            limit: now + Duration::from_secs(if model { 65 } else { 20 }),
        }
    }

    pub fn deadline(&self) -> Instant {
        self.deadline
    }

    pub fn advance(&mut self, stage: &str, now: Instant) {
        let (phase, seconds) = match stage {
            "model" => (Phase::Model, 45),
            "audio" => (Phase::Audio, 10),
            _ => return,
        };
        if self.phase != Phase::Scan && phase > self.phase {
            self.phase = phase;
            self.deadline = self.limit.min(now + Duration::from_secs(seconds));
        }
    }

    pub fn error(&self, now: Instant) -> Option<&'static str> {
        (now >= self.deadline).then_some(match self.phase {
            Phase::Scan => "scanTimeout",
            Phase::Engine => "engineTimeout",
            Phase::Model => "modelTimeout",
            Phase::Audio => "audioTimeout",
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    fn seconds(n: u64) -> Duration {
        Duration::from_secs(n)
    }

    #[test]
    fn a_silent_driver_times_out_in_its_own_phase() {
        let now = Instant::now();
        let mut run = Startup::new(now, false, false);
        run.advance("audio", now + seconds(2));
        assert_eq!(run.error(now + seconds(11)), None);
        assert_eq!(run.error(now + seconds(12)), Some("audioTimeout"));
        assert_eq!(
            Startup::new(now, true, false).error(now + seconds(10)),
            Some("scanTimeout")
        );
    }

    #[test]
    fn stages_cannot_extend_the_overall_model_deadline() {
        let now = Instant::now();
        let mut run = Startup::new(now, false, true);
        run.advance("model", now + seconds(15));
        run.advance("model", now + seconds(50));
        assert_eq!(run.deadline(), now + seconds(60));
        run.advance("audio", now + seconds(59));
        assert_eq!(run.error(now + seconds(65)), Some("audioTimeout"));
    }

    #[test]
    fn readiness_needs_the_first_engine_reply() {
        let now = Instant::now();
        let run = Startup::new(now, false, true);
        assert_eq!(run.error(now + seconds(19)), None);
        assert_eq!(run.error(now + seconds(20)), Some("engineTimeout"));
    }
}
