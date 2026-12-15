#![windows_subsystem = "windows"]
mod presence;
mod startup;
mod worker;

use base64::{Engine, engine::general_purpose::STANDARD};
use serde_json::{Value, json};
use std::{
    fs,
    path::{Path, PathBuf},
    time::{Duration, Instant},
};
use tao::{
    dpi::LogicalSize,
    event::{Event, StartCause, WindowEvent},
    event_loop::{ControlFlow, EventLoopBuilder},
    platform::windows::{IconExtWindows, WindowBuilderExtWindows, WindowExtWindows},
    window::{Icon, WindowBuilder},
};
use wry::{DragDropEvent, WebViewBuilder};

fn pick(kind: &str, path: Option<PathBuf>) -> Option<Value> {
    let ext: &[&str] = match kind {
        "model" | "relink" => &["pth"],
        "index" | "indexNow" => &["index"],
        _ => &["png", "jpg", "jpeg", "webp"],
    };
    let p = path.or_else(|| rfd::FileDialog::new().add_filter(kind, ext).pick_file())?;
    let suffix = p.extension()?.to_str()?.to_ascii_lowercase();
    if !ext.contains(&suffix.as_str()) {
        return None;
    }
    let mut value = p.to_string_lossy().to_string();
    if kind == "avatar" {
        let bytes = fs::metadata(&p)
            .ok()
            .filter(|m| m.len() <= 5_000_000)
            .and_then(|_| fs::read(&p).ok());
        let Some(b) = bytes else {
            return Some(json!({"error":"PNG / JPG / WebP ≤ 5 MB","notice":true}));
        };
        let mime = if suffix == "jpg" { "jpeg" } else { &suffix };
        value = format!("data:image/{mime};base64,{}", STANDARD.encode(b));
    }
    Some(json!({"pick":kind,"value":value,"name":p.file_stem()?.to_string_lossy()}))
}

fn save(prefs: &Path, data: &Value) -> std::io::Result<()> {
    let tmp = prefs.with_extension(format!("{}.tmp", std::process::id()));
    fs::write(&tmp, data.to_string())?;
    fs::rename(tmp, prefs)
}

fn main() {
    let exe = std::env::current_exe().unwrap();
    let mut root = exe.parent().unwrap().to_path_buf();
    if matches!(
        root.file_name().and_then(|s| s.to_str()),
        Some("release" | "debug")
    ) && root.parent().and_then(Path::file_name) == Some("target".as_ref())
    {
        root = root.parent().unwrap().parent().unwrap().to_path_buf();
    }
    let dir = PathBuf::from(std::env::var_os("LOCALAPPDATA").unwrap()).join("YumeVoiceChanger");
    fs::create_dir_all(&dir).unwrap();
    let prefs = dir.join("library.json");
    let el = EventLoopBuilder::<Value>::with_user_event().build();
    let win = WindowBuilder::new()
        .with_title("Yume Beta")
        .with_decorations(false)
        .with_drag_and_drop(false)
        .with_window_icon(Icon::from_resource(1, None).ok())
        .with_inner_size(LogicalSize::new(1170., 790.))
        .with_min_inner_size(LogicalSize::new(880., 660.))
        .build(&el)
        .unwrap();
    // DWM applies the native rounded mask on Windows 11.
    let preference = windows_sys::Win32::Graphics::Dwm::DWMWCP_ROUND;
    unsafe {
        windows_sys::Win32::Graphics::Dwm::DwmSetWindowAttribute(
            win.hwnd() as _,
            windows_sys::Win32::Graphics::Dwm::DWMWA_WINDOW_CORNER_PREFERENCE as u32,
            (&preference as *const i32).cast(),
            4,
        );
    }
    let ipc = el.create_proxy();
    let files = el.create_proxy();
    let web = WebViewBuilder::new()
        .with_html(include_str!("../dist/index.html"))
        .with_drag_drop_handler(move |event| {
            if let DragDropEvent::Drop { paths, .. } = event
                && let Some(p) = paths
                    .into_iter()
                    .find(|p| p.extension().is_some_and(|s| s.eq_ignore_ascii_case("pth")))
            {
                let _ = files.send_event(json!({"op":"drop","path":p}));
            }
            true
        })
        .with_ipc_handler(move |req| {
            if let Ok(v) = serde_json::from_str(req.body()) {
                let _ = ipc.send_event(v);
            }
        })
        .build(&win)
        .unwrap();
    let proxy = el.create_proxy();
    let rpc_events = el.create_proxy();
    let rpc = presence::start(move |status| {
        let _ = rpc_events.send_event(json!({"op":"rpcStatus","status":status}));
    });
    let mut child = None;
    let mut generation = 0u64;
    let mut startup: Option<startup::Startup> = None;
    let mut closing = None;
    let process = move |e: Event<'_, Value>,
                        _: &tao::event_loop::EventLoopWindowTarget<Value>,
                        flow: &mut ControlFlow| {
        let send = |data: Value| {
            let _ = web.evaluate_script(&format!("window.receive?.({data})"));
        };
        if closing.is_none()
            && let Some(error) = startup.as_ref().and_then(|s| s.error(Instant::now()))
        {
            generation += 1;
            startup = None;
            drop(child.take());
            send(json!({"error":error}));
        }
        *flow = closing
            .or_else(|| startup.as_ref().map(startup::Startup::deadline))
            .map_or(ControlFlow::Wait, ControlFlow::WaitUntil);
        let op = match e {
            Event::WindowEvent {
                event: WindowEvent::CloseRequested,
                ..
            } => {
                closing = Some(Instant::now() + Duration::from_secs(1));
                *flow = ControlFlow::WaitUntil(closing.unwrap());
                let _ = web.evaluate_script("window.persist?.()");
                return;
            }
            Event::NewEvents(StartCause::ResumeTimeReached { .. }) if closing.is_some() => {
                json!({"op":"exit"})
            }
            Event::UserEvent(v) => v,
            _ => return,
        };
        match op["op"].as_str().unwrap_or("") {
            "exit" => {
                let _ = rpc.send(None);
                drop(child.take());
                *flow = ControlFlow::Exit;
                return;
            }
            "minimize" => win.set_minimized(true),
            "maximize" => win.set_maximized(!win.is_maximized()),
            "resize" if !win.is_maximized() => {
                use tao::window::ResizeDirection::*;
                let direction = match op["edge"].as_str() {
                    Some("n") => North,
                    Some("s") => South,
                    Some("w") => West,
                    Some("e") => East,
                    Some("nw") => NorthWest,
                    Some("ne") => NorthEast,
                    Some("sw") => SouthWest,
                    Some("se") => SouthEast,
                    _ => return,
                };
                let _ = win.drag_resize_window(direction);
            }
            "drag" => {
                let _ = win.drag_window();
            }
            "presence" => {
                let _ = rpc.send(presence::mode(&op));
            }
            "rpcStatus" => send(json!({"rpcStatus":op["status"]})),
            "load" => send(
                json!({"prefs":fs::read(&prefs).ok().and_then(|b|serde_json::from_slice::<Value>(&b).ok())}),
            ),
            "save" => {
                if let Err(e) = save(&prefs, &op["data"]) {
                    send(json!({"error":e.to_string(),"notice":true}))
                }
            }
            "drop" if child.is_none() => {
                if let Some(data) = op["path"]
                    .as_str()
                    .and_then(|p| pick("model", Some(PathBuf::from(p))))
                {
                    send(data)
                }
            }
            kind @ ("model" | "relink" | "index" | "indexNow" | "avatar") => {
                if let Some(data) = pick(kind, None) {
                    send(data)
                }
            }
            "stop" => {
                generation += 1;
                startup = None;
                drop(child.take());
                send(json!({"state":"idle"}));
            }
            kind @ ("devices" | "start") => {
                generation += 1;
                startup = None;
                drop(child.take());
                match worker::spawn(&root, &dir, &op, generation, proxy.clone()) {
                    Ok(c) => {
                        child = Some(c);
                        let model = op["model"].as_str().is_some_and(|s| !s.is_empty());
                        startup = Some(startup::Startup::new(
                            Instant::now(),
                            kind == "devices",
                            model,
                        ));
                    }
                    Err(e) if e.kind() == std::io::ErrorKind::NotFound => {
                        send(json!({"error":"setup"}))
                    }
                    Err(e) => send(json!({"error":e.to_string()})),
                }
            }
            "reply" if op["id"] == generation && child.is_some() => {
                let data = &op["data"];
                if let Some(stage) = data["stage"].as_str()
                    && let Some(current) = &mut startup
                {
                    current.advance(stage, Instant::now());
                }
                if data["state"] == "live" {
                    startup = None;
                }
                let ended = data["ended"] == true;
                let failure = data["error"].is_string();
                if ended || failure || data["devices"].is_array() {
                    generation += 1;
                    startup = None;
                    drop(child.take());
                }
                if ended && !failure {
                    send(json!({"error":"stopped"}));
                } else {
                    send(data.clone());
                }
            }
            _ => {}
        }
        *flow = closing
            .or_else(|| startup.as_ref().map(startup::Startup::deadline))
            .map_or(ControlFlow::Wait, ControlFlow::WaitUntil);
    };
    el.run(process);
}
