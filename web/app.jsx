import { tap } from "./sound";
import React, { useEffect, useRef, useState, useLayoutEffect } from "react";
import { createRoot } from "react-dom/client";
import {
  Minus,
  Maximize2,
  VolumeX,
  AudioLines,
  Camera,
  Check,
  ChevronDown,
  CircleHelp,
  FilePlus2,
  Globe2,
  Headphones,
  Heart,
  Mic,
  Pencil,
  Plus,
  Power,
  RefreshCw,
  Search,
  Square,
  Trash2,
  X,
  LoaderCircle,
  AlertCircle,
  FolderOpen,
  Volume2,
} from "lucide-react";
import { base, blank, file, findVoice, restore } from "./profiles";
import { Presets, InputControls, VoiceControls } from "./controls";
import { Mark, Muse, SantaHat } from "./art";
import { languages, translate } from "./i18n";
import "@fontsource-variable/manrope/wght.css";
import "@fontsource-variable/inter/wght.css";
import "./style.css";

const post = (op, data = {}) =>
  window.ipc?.postMessage(JSON.stringify({ ...data, op }));
function IconButton({ title, children, ...rest }) {
  return (
    <button
      type="button"
      className="icon"
      title={title}
      aria-label={title}
      {...rest}
    >
      {children}
    </button>
  );
}
function Portrait({ voice }) {
  if (voice.avatar)
    return <img className="portrait" src={voice.avatar} alt="" />;
  return (
    <span className="portrait">
      {voice.model ? voice.name.slice(0, 1).toUpperCase() : <AudioLines />}
    </span>
  );
}
function Menu({ value, items, onChange, disabled, placeholder, id, children }) {
  const box = useRef(null);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const dismiss = (e) => {
      if (!box.current?.contains(e.target) || e.key === "Escape")
        setOpen(false);
    };
    window.addEventListener("pointerdown", dismiss);
    window.addEventListener("keydown", dismiss);
    return () => {
      window.removeEventListener("pointerdown", dismiss);
      window.removeEventListener("keydown", dismiss);
    };
  }, []);
  const choice = items.find((i) => i.value === value);
  return (
    <div
      ref={box}
      className={"menu " + id}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false);
      }}
    >
      <button
        className="select"
        aria-expanded={open}
        aria-haspopup="listbox"
        disabled={disabled}
        onClick={() => setOpen(!open)}
        title={choice?.label}
      >
        {children}
        <span>{choice?.short || choice?.label || placeholder}</span>
        <ChevronDown size={16} />
      </button>
      {open && (
        <div role="listbox" className="options">
          {items.map((item) => (
            <button
              key={item.value}
              role="option"
              aria-selected={value === item.value}
              onClick={() => {
                onChange(item.value);
                setOpen(false);
              }}
            >
              <span>{item.label}</span>
              {value === item.value && <Check size={16} />}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
function Dialog({ close, title, children }) {
  const ref = useRef(null);
  useEffect(() => {
    ref.current.showModal();
  }, []);
  return (
    <dialog
      ref={ref}
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
      onClick={(e) => {
        if (e.target === ref.current) close();
      }}
    >
      <div className="sheet">
        <div className="row">
          <h2>{title}</h2>
          <IconButton title="×" onClick={close}>
            <X />
          </IconButton>
        </div>
        {children}
      </div>
    </dialog>
  );
}
function Wave({ level }) {
  return (
    <div className="wave" aria-hidden="true">
      {Array.from({ length: 94 }, (_, i) => {
        const x = i / 93,
          a = 0.5 + 0.3 * Math.sin(i * 0.35) + 0.16 * Math.sin(i * 1.173);
        const h = 3 + Math.pow(Math.sin(x * Math.PI), 1.2) * (12 + 48 * a);
        return (
          <i
            key={i}
            style={{
              height: h,
              transform: "scaleY(" + (1 + level * ((i % 4) + 1) * 0.35) + ")",
            }}
          />
        );
      })}
    </div>
  );
}
function App() {
  const [p, setP] = useState(blank),
    [loaded, setLoaded] = useState(false);
  const [state, setState] = useState("idle"),
    [devices, setDevices] = useState([]);
  const [scanning, scan] = useState(false),
    [error, setError] = useState("");
  const [stats, setStats] = useState({}),
    [modal, setModal] = useState("");
  const [draft, setDraft] = useState(null),
    [query, setQuery] = useState(""),
    [onlyFav, fav] = useState(false);
  const [rpcStatus, setRpcStatus] = useState("waiting");
  const [stage, setStage] = useState("engine");
  const search = useRef(null);
  const power = useRef(null);
  const avatarTicket = useRef(0);
  const t = (k) => translate(p.lang, k);
  const rpcLabel = !p.rpc
    ? t("rpcOff")
    : t(rpcStatus === "connected" ? "rpcConnected" : "rpcWaiting");
  const direct = p.sel < 0,
    v = direct ? { ...p.direct, name: t("dry") } : p.voices[p.sel];
  const busy = state !== "idle",
    level = stats.level || 0;
  const patch = (changes) => setP((old) => ({ ...old, ...changes }));
  const change = (changes) =>
    setP((old) =>
      old.sel < 0
        ? { ...old, direct: { ...old.direct, ...changes } }
        : {
            ...old,
            voices: old.voices.map((o, i) =>
              i === old.sel ? { ...o, ...changes } : o,
            ),
          },
    );
  const edit = () => {
    setDraft(v);
    setModal("edit");
  };
  const close = () => {
    avatarTicket.current++;
    setDraft(null);
    setModal("");
  };
  const select = (sel) => {
    patch({ sel });
    setError("");
    setStats({});
  };
  const refresh = () => {
    scan(true);
    setError("");
    post("devices");
  };
  const deviceOptions = (key) =>
    devices
      .filter((d) => d[key])
      .map((d) => ({
        label: d.name,
        short: d.name.split(" · ")[0],
        value: d.id,
      }));
  const inputs = deviceOptions("mic"),
    outputs = deviceOptions("out");
  function match(items, key, pattern) {
    if (p[key]) return items.find((i) => i.label === p[key]);
    return (
      items.find((i) => pattern.test(i.label)) ||
      (key === "mic"
        ? items.find((i) => !/cable|virtual|steam/i.test(i.label))
        : null)
    );
  }
  const input = match(inputs, "mic", /USB Microphone/i);
  const output = match(outputs, "out", /^CABLE Input/i);

  useLayoutEffect(() => {
    window.receive = (d) => {
      if (d.rpcStatus) setRpcStatus(d.rpcStatus);
      if ("prefs" in d) {
        setP(restore(d.prefs, languages.length));
        setLoaded(true);
        refresh();
      }
      if (d.devices) {
        setDevices(d.devices);
        scan(false);
      }
      if (d.pick === "model" && !modal && !busy) {
        const index = findVoice(p.voices, d.value);
        if (index !== -1) select(index);
        else {
          const item = { ...base, model: d.value, name: d.name || "RVC" };
          patch({ voices: [...p.voices, item], sel: p.voices.length });
          setDraft(item);
          setModal("edit");
        }
        setQuery("");
        fav(false);
        setError("");
      }
      if (d.pick === "indexNow") change({ index: d.value });
      if (d.pick === "relink" && modal === "edit") {
        const other = findVoice(p.voices, d.value);
        if (other !== -1 && other !== p.sel) alert(t("duplicate"));
        else setDraft((old) => ({ ...old, model: d.value }));
      }
      if (d.pick === "avatar" && modal === "edit") {
        const ticket = ++avatarTicket.current;
        const image = new Image();
        image.onload = () => {
          if (ticket !== avatarTicket.current) return;
          const c = document.createElement("canvas"),
            n = Math.min(image.width, image.height);
          c.width = c.height = Math.min(n, 640);
          c.getContext("2d").drawImage(
            image,
            (image.width - n) / 2,
            (image.height - n) / 2,
            n,
            n,
            0,
            0,
            c.width,
            c.height,
          );
          const avatar = c.toDataURL("image/webp", 0.92);
          setDraft((old) => ({ ...old, avatar }));
        };
        image.onerror = () => {
          if (ticket === avatarTicket.current) alert("PNG / JPG / WebP");
        };
        image.src = d.value;
      }
      if (d.pick === "index") setDraft((old) => ({ ...old, index: d.value }));
      if (d.stage) setStage(d.stage);
      if (d.state) {
        setState(d.state);
        setStats(d);
        setError("");
      }
      if (d.error && d.notice && modal) {
        alert(d.error);
        return;
      }
      if (d.error) {
        setError(d.error);
        if (!d.notice) {
          setState("idle");
          setStats({});
          scan(false);
        }
      }
      if (d.ended && (busy || scanning) && !d.ok) {
        setState("idle");
        scan(false);
        setStats({});
        setError((old) => old || "stopped");
      }
      if (d.level != null) setStats((old) => ({ ...old, ...d }));
    };
  });
  useEffect(() => {
    post("load");
  }, []);
  useEffect(() => {
    document.documentElement.lang = ["en", "ru", "es", "kk"][p.lang];
  }, [p.lang]);
  useEffect(() => {
    if (!loaded) return;
    const timer = setTimeout(() => post("save", { data: p }), 140);
    window.persist = () => {
      clearTimeout(timer);
      post("save", { data: p });
      post("exit");
    };
    return () => clearTimeout(timer);
  }, [p, loaded]);
  useEffect(() => {
    if (loaded)
      post("presence", { enabled: p.rpc, live: state === "live", direct });
  }, [p.rpc, state, loaded, direct]);
  useEffect(() => {
    const shortcut = (e) => {
      if (modal || e.repeat || !e.ctrlKey || e.altKey || e.shiftKey) return;
      if (e.code === "KeyF") {
        e.preventDefault();
        search.current?.select();
      } else if (e.key === "Enter" && e.target.tagName !== "INPUT") {
        e.preventDefault();
        power.current?.click();
      }
    };
    window.addEventListener("keydown", shortcut);
    return () => window.removeEventListener("keydown", shortcut);
  }, [modal]);
  const drag = (e) => {
    if (e.button === 0 && !e.target.closest("button,.menu")) post("drag");
  };
  function start() {
    if (busy) {
      post("stop");
      return;
    }
    const { avatar, name, ...settings } = v;
    setError("");
    setStage("engine");
    setState("starting");
    post("start", {
      ...settings,
      mic: input.value,
      out: output.value,
      micName: input.label,
      outName: output.label,
    });
  }
  const profiles = [{ name: t("dry") }, ...p.voices]
    .map((o, i) => ({ ...o, id: i - 1 }))
    .filter(
      (o) =>
        (!onlyFav || o.fav) &&
        o.name.toLocaleLowerCase().includes(query.toLocaleLowerCase()),
    );
  function remove() {
    patch({ voices: p.voices.filter((_, i) => i !== p.sel), sel: -1 });
    close();
    setError("");
  }
  const langs = languages.map((label, value) => ({ label, value }));
  function playClick(e) {
    const button = e.target.closest("button");
    if (
      button &&
      !button.disabled &&
      e.isTrusted && p.uiSound
    )
      tap(button);
  }
  return (
    <div className="app" onClickCapture={playClick}>
      {["n", "s", "e", "w", "ne", "nw", "se", "sw"].map((edge) => (
        <div
          key={edge}
          className={"edge " + edge}
          onMouseDown={(e) => {
            if (e.button === 0) post("resize", { edge });
          }}
        />
      ))}
      <aside>
        <div className="brand" onMouseDown={drag}>
          <span className="brandIcon">
            <Mark />
            <SantaHat />
          </span>
          yume <span className="beta-label">Beta</span>
        </div>
        <div className="row libtitle">
          <h2>
            {t("library")}
            <small>{p.voices.length + 1}</small>
          </h2>
          <IconButton
            title={t("starred")}
            aria-pressed={onlyFav}
            onClick={() => fav(!onlyFav)}
          >
            <Heart fill={onlyFav ? "currentColor" : "none"} />
          </IconButton>
        </div>
        <label className="search">
          <Search size={17} />
          <input
            ref={search}
            aria-keyshortcuts="Control+F"
            title={t("search") + " (Ctrl+F)"}
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                setQuery("");
                e.target.blur();
              }
            }}
            value={query}
            placeholder={t("search")}
            onChange={(e) => setQuery(e.target.value)}
          />
          {query && (
            <button onClick={() => setQuery("")}>
              <X size={14} />
            </button>
          )}
        </label>
        <div className="library">
          {profiles.map((o) => (
            <button
              className={"profile " + (o.id === p.sel ? "chosen" : "")}
              key={o.model || "dry"}
              disabled={busy}
              onClick={() => select(o.id)}
            >
              <Portrait voice={o} />
              <span className="name">{o.name}</span>
              {o.fav && <Heart size={14} fill="currentColor" />}
              {o.id === p.sel && <AudioLines className="selected" size={18} />}
            </button>
          ))}
          {!profiles.length ? (
            <p>{t("noResults")}</p>
          ) : (
            !p.voices.length && <p>{t("hint")}</p>
          )}
        </div>
        <button
          className="import"
          disabled={busy}
          onClick={() => post("model")}
        >
          <Plus size={19} />
          {t("add")}
        </button>
      </aside>
      <main>
        <header onMouseDown={drag}>
          <div className="title">{t("studio")}</div>
          <Menu
            items={langs}
            id="language"
            value={p.lang}
            onChange={(lang) => patch({ lang })}
          >
            <Globe2 size={17} />
          </Menu>
          <button
            className="icon"
            title={t("sounds")}
            aria-pressed={p.uiSound}
            onClick={() => patch({ uiSound: !p.uiSound })}
          >
            {p.uiSound ? <Volume2 /> : <VolumeX />}
          </button>
          <IconButton title={t("help")} onClick={() => setModal("help")}>
            <CircleHelp />
          </IconButton>
          <div className="windowControls">
            <IconButton title={t("minimize")} onClick={() => post("minimize")}>
              <Minus />
            </IconButton>
            <IconButton title={t("maximize")} onClick={() => post("maximize")}>
              <Maximize2 />
            </IconButton>
            <button
              className="icon close"
              title={t("close")}
              onClick={() => (window.persist ? window.persist() : post("exit"))}
            >
              <X />
            </button>
          </div>
        </header>
        <div className="body">
          <section className={"hero " + state} key={v.model || "dry"}>
            <div className="copy">
              <div className="eyebrow">
                <span className="dot" />
                {t("current")}
              </div>
              <h1 title={v.name} style={{ "--letters": v.name.length }}>
                {v.name}
              </h1>
              {direct ? (
                <p>{t("direct")}</p>
              ) : (
                <div className="row meta">
                  <span>{stats.version ? "RVC " + stats.version : "RVC"}</span>
                  <span>{v.index ? ".pth + .index" : ".pth"}</span>
                  <IconButton title={t("edit")} onClick={edit} disabled={busy}>
                    <Pencil />
                  </IconButton>
                  <IconButton
                    title={t("starred")}
                    aria-pressed={!!v.fav}
                    onClick={() => change({ fav: !v.fav })}
                  >
                    <Heart fill={v.fav ? "currentColor" : "none"} />
                  </IconButton>
                </div>
              )}
              <button
                ref={power}
                aria-keyshortcuts="Control+Enter"
                title={t(busy ? "stop" : "start") + " (Ctrl+Enter)"}
                className="primary switch"
                onClick={start}
                disabled={!busy && (!input || !output || scanning)}
              >
                {state === "starting" ? (
                  <LoaderCircle className="spin" />
                ) : busy ? (
                  <Square size={15} fill="currentColor" />
                ) : (
                  <Power />
                )}
                {t(busy ? "stop" : "start")}
              </button>
            </div>
            <div className="illustration">
              <Wave level={level} />
              {v.avatar ? (
                <button
                  className="bigPicture"
                  title={t("edit")}
                  disabled={busy}
                  onClick={edit}
                >
                  <img src={v.avatar} alt="" />
                </button>
              ) : (
                <Muse level={level} />
              )}
            </div>
          </section>
          <Presets voice={v} busy={busy} change={change} t={t} />
          <div className="columns">
            <section className="audio">
              <div className="row heading">
                <h2>{t("devices")}</h2>
                <IconButton
                  title={t("refresh")}
                  onClick={refresh}
                  disabled={busy || scanning}
                >
                  <RefreshCw className={scanning ? "spin" : ""} />
                </IconButton>
              </div>
              {[
                ["mic", "input", inputs, input, Mic],
                ["out", "output", outputs, output, Headphones],
              ].map(([key, title, items, choice, Icon]) => (
                <div key={key} className="device">
                  <div>{t(title)}</div>
                  <Menu
                    items={items}
                    id={key}
                    value={choice?.value}
                    placeholder={t("missing")}
                    disabled={busy || scanning}
                    onChange={(id) =>
                      patch({ [key]: items.find((x) => x.value === id).label })
                    }
                  >
                    <Icon size={18} />
                  </Menu>
                </div>
              ))}
              <InputControls voice={v} busy={busy} change={change} t={t} />
            </section>
            <VoiceControls
              key={v.model || "dry"}
              voice={v}
              busy={busy}
              change={change}
              t={t}
              attach={() => post("indexNow")}
              help={() => setModal("help")}
            />
          </div>
        </div>
        <footer>
          <div className={"status " + state} role="status">
            <i />
            {state === "starting" ? t(({
              engine: "engineStarting", model: "modelStarting", audio: "audioStarting",
            })[stage] || "starting") : t(state)}
          </div>
          {stats.device && (
            <span className="chip">{stats.device.toUpperCase()}</span>
          )}
          {stats.ms != null && (
            <span title={t("tip")}>
              {stats.ms} {t("ms")} {stats.ms > v.block ? t("slow") : ""}
            </span>
          )}
          <button
            className="rpc"
            aria-pressed={p.rpc}
            title={rpcLabel}
            aria-label={rpcLabel}
            onClick={() => {
              setRpcStatus("waiting");
              patch({ rpc: !p.rpc });
            }}
          >
            <i aria-hidden="true" className={p.rpc ? rpcStatus : "off"} />
            Discord RPC <span className="toggle" />
          </button>
          <div className="meter" aria-label={t("input")}>
            <Mic size={16} />
            {Array.from({ length: 26 }, (_, i) => (
              <i key={i} className={level * 26 > i ? "lit" : ""} />
            ))}
          </div>
        </footer>
      </main>
      {error && (
        <div className="error">
          <AlertCircle />
          <span>{t(error)}</span>
          <IconButton title={t("close")} onClick={() => setError("")}>
            <X />
          </IconButton>
        </div>
      )}
      {modal === "help" && (
        <Dialog close={close} title={t("help")}>
          <p>{t("guide")}</p>
          <p>{t("tip")}</p>
          <p>{t("shortcuts")}</p>
        </Dialog>
      )}
      {modal === "confirm" && (
        <Dialog close={close} title={t("remove")}>
          <p>{t("confirm")}</p>
          <div className="row actions">
            <button className="secondary" onClick={close}>
              {t("cancel")}
            </button>
            <button className="primary" onClick={remove}>
              {t("remove")}
            </button>
          </div>
        </Dialog>
      )}
      {modal === "edit" && (
        <Dialog close={close} title={t("edit")}>
          <div className="editor">
            <button
              className="picture"
              title={t("avatar")}
              onClick={() => post("avatar")}
            >
              <Portrait voice={draft} />
              <Camera size={24} />
            </button>
            <label>
              {t("name")}
              <input
                maxLength={60}
                value={draft.name}
                onChange={(e) => setDraft({ ...draft, name: e.target.value })}
              />
            </label>
          </div>
          <div className="line">
            <button
              className="attach relink"
              title={t("relink")}
              aria-label={t("relink")}
              onClick={() => post("relink")}
            >
              <FolderOpen size={18} />
              <span title={draft.model}>{file(draft.model)}</span>
              <RefreshCw size={15} />
            </button>
          </div>
          <div className="line">
            <button className="attach" onClick={() => post("index")}>
              <FilePlus2 size={18} />
              <span>{file(draft.index) || t("index")}</span>
            </button>
            {draft.index && (
              <IconButton
                title={t("detach")}
                onClick={() => setDraft({ ...draft, index: "" })}
              >
                <X />
              </IconButton>
            )}
          </div>
          <p>{t("attach")}</p>
          <div className="row actions">
            <IconButton title={t("remove")} onClick={() => setModal("confirm")}>
              <Trash2 />
            </IconButton>
            <button className="secondary" onClick={close}>
              {t("cancel")}
            </button>
            <button
              className="primary"
              disabled={!draft.name.trim()}
              onClick={() => {
                if (draft.model !== v.model) {
                  setStats({});
                  setError("");
                }
                change({ ...draft, name: draft.name.trim() });
                close();
              }}
            >
              {t("save")}
            </button>
          </div>
        </Dialog>
      )}
    </div>
  );
}
createRoot(document.getElementById("root")).render(<App />);
