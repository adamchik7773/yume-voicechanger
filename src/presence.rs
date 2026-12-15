use discord_rich_presence::{
    DiscordIpc, DiscordIpcClient,
    activity::{Activity, Timestamps},
};
use serde_json::Value;
use std::{
    sync::mpsc::{RecvTimeoutError, Sender, channel},
    time::{Duration, SystemTime, UNIX_EPOCH},
};

pub const APP_ID: &str = "1582125861501403269";

// Never forward strings from the webview or engine to Discord.
#[derive(Clone, Copy, PartialEq, Debug)]
pub enum Mode {
    Studio,
    Original,
    Converted,
}

pub fn mode(v: &Value) -> Option<Mode> {
    if v["enabled"] != true {
        return None;
    }
    Some(if v["live"] != true {
        Mode::Studio
    } else if v["direct"] == true {
        Mode::Original
    } else {
        Mode::Converted
    })
}

#[derive(Default)]
struct Session {
    current: Option<Mode>,
    since: i64,
    failures: u32,
}

impl Session {
    fn change(&mut self, next: Option<Mode>, now: i64) -> bool {
        if self.current == next {
            return false;
        }
        self.current = next;
        self.since = now;
        true
    }

    fn activity(&self) -> Option<Activity<'static>> {
        let state = match self.current? {
            Mode::Studio => "In the studio",
            Mode::Original => "Live · Original voice",
            Mode::Converted => "Live · RVC voice conversion",
        };
        Some(
            Activity::new()
                .details("Yume VoiceChanger")
                .state(state)
                .timestamps(Timestamps::new().start(self.since)),
        )
    }

    fn retry_after(&mut self, success: bool) -> Duration {
        if success {
            self.failures = 0;
            return Duration::from_secs(30);
        }
        let seconds = (3 << self.failures.min(4)).min(30);
        self.failures = self.failures.saturating_add(1);
        Duration::from_secs(seconds)
    }
}

fn publish<C: DiscordIpc>(
    connection: &mut Option<C>,
    payload: Activity<'_>,
    create: impl FnOnce() -> C,
) -> bool {
    if connection.is_none() {
        let mut client = create();
        if client.connect().is_err() {
            return false;
        }
        *connection = Some(client);
    }
    let client = connection.as_mut().unwrap();
    if client.set_activity(payload).is_err() {
        return false;
    }
    // A ping may arrive before the acknowledgment of SET_ACTIVITY.
    for _ in 0..4 {
        match client.recv() {
            Ok((3, ping)) => {
                if client.send(ping, 4).is_err() {
                    return false;
                }
            }
            Ok((1, reply)) => return reply["cmd"] == "SET_ACTIVITY" && reply["evt"] != "ERROR",
            _ => return false,
        }
    }
    false
}

pub fn start(report: impl Fn(&'static str) + Send + 'static) -> Sender<Option<Mode>> {
    let (tx, rx) = channel::<Option<Mode>>();
    std::thread::spawn(move || {
        let mut connection: Option<DiscordIpcClient> = None;
        let mut session = Session::default();
        let mut timeout = Duration::ZERO;
        loop {
            let update = if session.current.is_none() {
                rx.recv().map_err(|_| RecvTimeoutError::Disconnected)
            } else {
                rx.recv_timeout(timeout)
            };
            let closing = matches!(update, Err(RecvTimeoutError::Disconnected));
            if let Ok(requested) = update {
                let now = SystemTime::now()
                    .duration_since(UNIX_EPOCH)
                    .unwrap_or_default()
                    .as_secs() as i64;
                if !session.change(requested, now) {
                    continue;
                }
            }
            if closing || session.current.is_none() {
                if let Some(mut c) = connection.take() {
                    let _ = c.clear_activity();
                    let _ = c.close();
                }
                if closing {
                    break;
                }
                session.failures = 0;
                report("off");
                continue;
            }
            let success = publish(&mut connection, session.activity().unwrap(), || {
                DiscordIpcClient::new(APP_ID)
            });
            timeout = session.retry_after(success);
            if !success {
                connection = None;
            }
            report(if success { "connected" } else { "waiting" });
        }
    });
    tx
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn only_constant_activity_data_reaches_discord() {
        let mut s = Session::default();
        for (live, direct, label) in [
            (false, true, "In the studio"),
            (true, true, "Live · Original voice"),
            (true, false, "Live · RVC voice conversion"),
        ] {
            let request = json!({
                "enabled":true, "live":live, "direct":direct, "name":"Test voice",
                "model":"private.pth", "mic":"My microphone", "index":"path.index"
            });
            assert!(s.change(mode(&request), 42));
            assert_eq!(
                serde_json::to_value(s.activity()).unwrap(),
                json!({
                    "details":"Yume VoiceChanger", "state":label, "timestamps":{"start":42}
                })
            );
        }
        assert_eq!(mode(&json!({"enabled":"yes"})), None);
        s.change(mode(&json!({"enabled":false})), 43);
        assert!(s.activity().is_none());
    }

    #[test]
    fn ping_does_not_count_as_a_successful_update() {
        use discord_rich_presence::error::Error;
        use std::{
            collections::VecDeque,
            io::{Cursor, Read},
        };

        // Use the real codec with a scripted in-memory pipe.
        struct Pipe {
            incoming: Cursor<Vec<u8>>,
            outgoing: VecDeque<Vec<u8>>,
        }
        impl DiscordIpc for Pipe {
            fn get_client_id(&self) -> &str {
                APP_ID
            }
            fn connect_ipc(&mut self) -> Result<(), Error> {
                Ok(())
            }
            fn close(&mut self) -> Result<(), Error> {
                Ok(())
            }
            fn read(&mut self, data: &mut [u8]) -> Result<(), Error> {
                self.incoming.read_exact(data).map_err(Error::ReadError)
            }
            fn write(&mut self, data: &[u8]) -> Result<(), Error> {
                self.outgoing.push_back(data.to_vec());
                Ok(())
            }
        }
        let create = || {
            let mut pipe = Pipe {
                incoming: Cursor::default(),
                outgoing: VecDeque::new(),
            };
            pipe.send(json!({"evt":"READY"}), 1).unwrap();
            pipe.send(json!({"probe":1}), 3).unwrap();
            pipe.send(json!({"cmd":"SET_ACTIVITY","evt":"ERROR"}), 1)
                .unwrap();
            pipe.send(json!({"cmd":"SET_ACTIVITY"}), 1).unwrap();
            pipe.incoming = Cursor::new(pipe.outgoing.drain(..).flatten().collect());
            pipe
        };
        let mut connection = None;
        assert!(!publish(&mut connection, Activity::new(), create));
        let pipe = connection.as_ref().unwrap();
        assert_eq!(&pipe.outgoing[4][..4], &4_u32.to_le_bytes());
        assert_eq!(&pipe.outgoing[5], br#"{"probe":1}"#);
        assert!(publish(&mut connection, Activity::new(), || panic!(
            "unexpected new connection"
        )));
    }

    #[test]
    fn reconnect_preserves_session_and_recovers_fast_retry() {
        let mut s = Session::default();
        s.change(Some(Mode::Studio), 10);
        s.change(Some(Mode::Original), 25);
        for delay in [3, 6, 12, 24, 30, 30] {
            assert_eq!(s.retry_after(false).as_secs(), delay);
        }
        assert!(!s.change(Some(Mode::Original), 50));
        assert_eq!(s.since, 25);
        s.retry_after(true);
        assert_eq!(s.retry_after(false).as_secs(), 3);
        s.change(None, 60);
        s.change(Some(Mode::Original), 70);
        assert_eq!(s.since, 70);
    }
}
