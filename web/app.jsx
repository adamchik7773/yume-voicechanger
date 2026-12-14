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
  Music2,
  Pencil,
  Plus,
  Power,
  RefreshCw,
  RotateCcw,
  Search,
  SlidersHorizontal,
  Square,
  Trash2,
  X,
  LoaderCircle,
  AlertCircle,
  FolderOpen,
  ArrowUpRight,
  Volume2,
  Timer,
} from "lucide-react";
import { Mark, Muse } from "./art";
import { languages, translate } from "./i18n";
import "@fontsource-variable/manrope/wght.css";
import "@fontsource-variable/inter/wght.css";
import "./style.css";

const post = (op, data = {}) =>
  window.ipc?.postMessage(JSON.stringify({ ...data, op }));
const base = { pitch: 0, gain: 100, mix: 40, block: 320 };
const blank = {
  sound: true,
  rpc: true,
  lang: 1,
  voices: [],
  sel: -1,
  direct: { ...base, block: 40 },
};
const file = (path) => path?.split(/[\\/]/).pop();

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
function Slider({
  id,
  label,
  value,
  min,
  max,
  step = 1,
  unit,
  disabled,
  change,
  children,
}) {
  const pos = ((value - min) / (max - min)) * 100;
  return (
    <label className="slider">
      <span>
        {children}
        {label}
      </span>
      <input
        id={id}
        type="range"
        min={min}
        max={max}
        step={step}
        disabled={disabled}
        style={{ "--pos": pos + "%" }}
        value={value}
        onChange={(e) => change(+e.target.value)}
      />
      <output>
        {id === "pitch" && value > 0 ? "+" : ""}
        {value} {unit}
      </output>
    </label>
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
  const t = (k) => translate(p.lang, k);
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
  const close = () => setModal("");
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
      if ("prefs" in d) {
        const prev = d.prefs;
        if (prev && Array.isArray(prev.voices)) {
          const voices = prev.voices
            .filter((x) => x?.model && x.name)
            .map((o) => ({ ...base, ...o }));
          setP({
            ...blank,
            ...prev,
            voices,
            lang: languages[prev.lang] ? prev.lang : 1,
            sel: voices[prev.sel] ? prev.sel : -1,
          });
        }
        setLoaded(true);
        refresh();
      }
      if (d.devices) {
        setDevices(d.devices);
        scan(false);
      }
      if (d.pick === "model") {
        const index = p.voices.findIndex((x) => x.model === d.value);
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
      if (d.pick === "avatar") {
        const image = new Image();
        image.onload = () => {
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
        image.onerror = () => alert("PNG / JPG / WebP");
        image.src = d.value;
      }
      if (d.pick === "index") setDraft((old) => ({ ...old, index: d.value }));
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
      (p.sound || button.classList.contains("unmute"))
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
          <Mark />
          yume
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
            className={p.sound ? "icon" : "icon unmute"}
            title={t("sounds")}
            aria-pressed={p.sound}
            onClick={() => patch({ sound: !p.sound })}
          >
            {p.sound ? <Volume2 /> : <VolumeX />}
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
            </section>
            <section className="controls">
              <div className="row heading">
                <h2>{t("controls")}</h2>
                <IconButton
                  title={t("reset")}
                  disabled={busy}
                  onClick={() =>
                    change({ ...base, block: direct ? 40 : base.block })
                  }
                >
                  <RotateCcw />
                </IconButton>
              </div>
              <Slider
                id="gain"
                label={t("gain")}
                value={v.gain}
                min={0}
                max={200}
                unit="%"
                disabled={busy}
                change={(gain) => change({ gain })}
              >
                <Volume2 />
              </Slider>
              {!direct && (
                <Slider
                  id="pitch"
                  label={t("pitch")}
                  value={v.pitch}
                  min={-24}
                  max={24}
                  unit={t("semis")}
                  disabled={busy || stats.f0 === false}
                  change={(pitch) => change({ pitch })}
                >
                  <Music2 />
                </Slider>
              )}
              {!direct && v.index && (
                <Slider
                  id="mix"
                  label={t("mix")}
                  value={v.mix}
                  min={0}
                  max={100}
                  unit="%"
                  disabled={busy}
                  change={(mix) => change({ mix })}
                >
                  <SlidersHorizontal />
                </Slider>
              )}
              <Slider
                id="block"
                label={t("block")}
                value={v.block}
                min={direct ? 20 : 120}
                max={direct ? 160 : 800}
                step={direct ? 20 : 40}
                unit={t("ms")}
                disabled={busy}
                change={(block) => change({ block })}
              >
                <Timer />
              </Slider>
              {!direct && !v.index && (
                <button
                  className="attach"
                  disabled={busy}
                  onClick={() => post("indexNow")}
                >
                  <FilePlus2 size={16} />
                  {t("index")}
                </button>
              )}
              {direct && (
                <button className="guide" onClick={() => setModal("help")}>
                  {t("help")}
                  <ArrowUpRight size={16} />
                </button>
              )}
            </section>
          </div>
        </div>
        <footer>
          <div className={"status " + state}>
            <i />
            {t(state)}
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
            title="Discord Rich Presence"
            onClick={() => patch({ rpc: !p.rpc })}
          >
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
            <FolderOpen size={18} />
            <span title={draft.model}>{file(draft.model)}</span>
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
