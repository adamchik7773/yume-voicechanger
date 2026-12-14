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

pub fn mode(v: &Value) -> Option<&'static str> {
    if v["enabled"] != true {
        return None;
    }
    Some(if v["live"] != true {
        "In the studio"
    } else if v["direct"] == true {
        "Original voice"
    } else {
        "Live voice conversion"
    })
}

pub fn start() -> Sender<Option<&'static str>> {
    let (tx, rx) = channel::<Option<&'static str>>();
    std::thread::spawn(move || {
        let mut connection: Option<DiscordIpcClient> = None;
        let mut current = None;
        let start = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap_or_default()
            .as_secs() as i64;
        loop {
            let timeout = if connection.is_some() { 60 } else { 15 };
            match rx.recv_timeout(Duration::from_secs(timeout)) {
                Ok(next) => {
                    if next == current {
                        continue;
                    }
                    current = next;
                }
                Err(RecvTimeoutError::Disconnected) => break,
                Err(RecvTimeoutError::Timeout) => {}
            }
            let Some(status) = current else {
                if let Some(mut c) = connection.take() {
                    let _ = c.clear_activity();
                    let _ = c.close();
                }
                continue;
            };
            if connection.is_none() {
                let mut client = DiscordIpcClient::new(APP_ID);
                if client.connect().is_err() {
                    continue;
                }
                connection = Some(client);
            }
            let client = connection.as_mut().unwrap();
            let payload = Activity::new()
                .details("Yume VoiceChanger")
                .state(status)
                .timestamps(Timestamps::new().start(start));
            let result = client.set_activity(payload).and_then(|_| client.recv());
            if !matches!(result,Ok((1,ref reply)) if reply["evt"]!="ERROR") {
                connection = None;
            }
        }
    });
    tx
}
