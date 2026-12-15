import React, { useState } from "react";
import {
  ArrowUpRight, AudioLines, CircleHelp, FilePlus2, Gauge, Mic, Music2,
  Radio, RotateCcw, SlidersHorizontal, Sparkles, Speech, Timer, Volume2,
  Waves, Wind, AudioWaveform, Blend, Activity, MoveVertical,
} from "lucide-react";
import { base, presetName, presets, ranges } from "./profiles";

const presetIcons = { natural: Waves, speech: Speech, warm: Radio, bright: Sparkles };

export function Presets({ voice, busy, change, t }) {
  const active = presetName(voice);
  return (
    <div className="presets" role="group" aria-label={t("presets")}>
      <span className="presetTitle">
        <SlidersHorizontal size={17} /> {t(active ? "presets" : "custom")}
      </span>
      {Object.entries(presets).map(([id, settings]) => {
        const Icon = presetIcons[id];
        return (
          <button
            key={id}
            className="preset"
            data-preset={id}
            title={t(id + "Tip")}
            disabled={busy}
            aria-pressed={active === id}
            onClick={() => change(settings)}
          >
            <Icon size={16} /> {t(id)}
          </button>
        );
      })}
      <button
        className="icon"
        title={t("resetAll")}
        aria-label={t("resetAll")}
        disabled={busy}
        onClick={() => change({ ...base, block: voice.model ? base.block : 40 })}
      >
        <RotateCcw size={17} />
      </button>
    </div>
  );
}

const icons = {
  trim: Mic, gate: AudioLines, gain: Volume2, pitch: Music2,
  mix: SlidersHorizontal, block: Timer, lowCut: Wind, bass: Waves,
  clarity: Sparkles, release: Timer, ceiling: Gauge, f0Min: MoveVertical,
  f0Max: Activity, smooth: AudioWaveform, crossfade: Blend,
};

function Parameter({ id, voice, t, busy, change, onHint }) {
  const Icon = icons[id];
  const [min, max, step, , unit] = id === "block" && !voice.model
    ? [20, 160, 20, 40, "ms"]
    : ranges[id];
  const value = voice[id];
  const pos = ((value - min) / (max - min)) * 100;
  const off = (id === "gate" && value === -75) ||
    ((id === "lowCut" || id === "smooth") && value === 0);
  const sign = ["trim", "pitch", "bass", "clarity"].includes(id) && value > 0;
  const display = off ? t("off") : (sign ? "+" : "") + value + " " + t(unit);
  const tip = t(id + "Tip");
  return (
    <label
      className="slider"
      title={tip}
      onMouseEnter={() => onHint?.(id)}
      onMouseLeave={() => onHint?.("")}
      onFocus={() => onHint?.(id)}
      onBlur={() => onHint?.("")}
    >
      <span><Icon />{t(id)}</span>
      <input
        id={id} type="range" min={min} max={max} step={step} disabled={busy}
        style={{ "--pos": pos + "%" }} value={value}
        aria-label={t(id)} aria-valuetext={display}
        onChange={(e) => change({ [id]: +e.target.value })}
      />
      <output htmlFor={id}>{display}</output>
    </label>
  );
}

export function InputControls(props) {
  return (
    <div className="inputControls">
      <Parameter {...props} id="trim" />
      <Parameter {...props} id="gate" />
    </div>
  );
}

export function VoiceControls({ voice, busy, change, t, attach, help }) {
  const [tab, select] = useState("basic");
  const [hint, setHint] = useState("");
  const direct = !voice.model;
  const groups = {
    basic: direct ? ["gain", "block"] :
      voice.index ? ["gain", "pitch", "mix", "block"] : ["gain", "pitch", "block"],
    effects: ["lowCut", "bass", "clarity", "release", "ceiling"],
  };
  if (!direct) groups.rvc = ["f0Min", "f0Max", "smooth", "crossfade"];
  const active = groups[tab] ? tab : "basic";
  const tip = hint || active;
  return (
    <section className="controls">
      <div className="controlTabs" role="group" aria-label={t("controls")}>
        {Object.keys(groups).map((id) => (
          <button
            key={id}
            data-panel={id}
            aria-pressed={id === active}
            onClick={() => { select(id); setHint(""); }}
          >
            {t(id)}
          </button>
        ))}
      </div>
      <div className="paramPanel" key={active}>
        {groups[active].map((id) => (
          <Parameter
            key={id} id={id} voice={voice} change={change} t={t}
            busy={busy || (id === "release" && voice.gate === -75)}
            onHint={setHint}
          />
        ))}
        {active === "basic" && !direct && !voice.index && (
          <button className="attach" disabled={busy} onClick={attach}>
            <FilePlus2 size={16} />{t("index")}
          </button>
        )}
        {active === "basic" && direct && (
          <button className="guide" onClick={help}>{t("help")}<ArrowUpRight size={16} /></button>
        )}
        <p className="paramNote"><CircleHelp size={14} />{t(tip + "Tip")}</p>
      </div>
    </section>
  );
}
