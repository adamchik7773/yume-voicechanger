// [minimum, maximum, step, default, display unit]
export const ranges = {
  pitch: [-24, 24, 1, 0, "semis"],
  gain: [0, 200, 1, 100, "%"],
  mix: [0, 100, 1, 40, "%"],
  block: [120, 800, 40, 320, "ms"],
  trim: [-18, 18, 1, 0, "db"],
  gate: [-75, -20, 1, -75, "db"],
  release: [20, 400, 10, 140, "ms"],
  lowCut: [0, 200, 10, 0, "hz"],
  bass: [-9, 9, 1, 0, "db"],
  clarity: [-9, 9, 1, 0, "db"],
  ceiling: [-12, 0, 1, 0, "db"],
  f0Min: [40, 150, 5, 50, "hz"],
  f0Max: [300, 1100, 50, 1100, "hz"],
  smooth: [0, 30, 10, 0, "ms"],
  crossfade: [5, 40, 5, 20, "ms"],
};
export const base = Object.fromEntries(
  Object.entries(ranges).map(([key, spec]) => [key, spec[3]]),
);

// Presets never touch routing, trim, level, block size, or the RVC voice.
export const presets = {
  natural: { gate: -75, release: 140, lowCut: 0, bass: 0, clarity: 0, ceiling: 0 },
  speech: { gate: -50, release: 170, lowCut: 90, bass: -1, clarity: 3, ceiling: -2 },
  warm: { gate: -56, release: 200, lowCut: 60, bass: 3, clarity: -1, ceiling: -3 },
  bright: { gate: -52, release: 140, lowCut: 110, bass: -2, clarity: 4, ceiling: -3 },
};
export const presetName = (voice) => Object.keys(presets).find((key) =>
  Object.entries(presets[key]).every(([id, value]) => voice[id] === value),
);

export const blank = {
  sound: false,
  uiSound: false,
  rpc: true,
  lang: 1,
  voices: [],
  sel: -1,
  direct: { ...base, block: 40 },
};
export const file = (path) => path?.split(/[\\/]/).pop();

const pathKey = (path) => path.replaceAll("/", "\\").toLowerCase();
export const findVoice = (voices, path) =>
  voices.findIndex((v) => pathKey(v.model) === pathKey(path));

function settings(o, direct) {
  const settings = {};
  for (const [id, spec] of Object.entries(ranges)) {
    const [min, max, step, fallback] =
      direct && id === "block" ? [20, 160, 20, 40] : spec;
    const value = o?.[id];
    settings[id] = Number.isInteger(value) && value >= min &&
      value <= max && (value - min) % step === 0 ? value : fallback;
  }
  return settings;
}

export function restore(prefs, languageCount) {
  if (!Array.isArray(prefs?.voices)) return blank;
  const voices = [];
  let sel = -1;
  prefs.voices.forEach((v, index) => {
    if (typeof v?.model !== "string" || !v.model.trim()) return;
    const name = typeof v.name === "string" && v.name.trim();
    if (index === prefs.sel) sel = voices.length;
    voices.push({
      ...settings(v, false),
      model: v.model,
      name: name || file(v.model).replace(/\.pth$/i, "") || "RVC",
      index: typeof v.index === "string" ? v.index : "",
      avatar: typeof v.avatar === "string" ? v.avatar : "",
      fav: v.fav === true,
    });
  });
  const lang = prefs.lang;
  return {
    ...blank,
    sound: prefs.sound === true, // Preserve the legacy value for older builds.
    uiSound: prefs.uiSound === true,
    rpc: prefs.rpc === undefined ? blank.rpc : prefs.rpc === true,
    mic: typeof prefs.mic === "string" ? prefs.mic : undefined,
    out: typeof prefs.out === "string" ? prefs.out : undefined,
    lang: Number.isInteger(lang) && lang >= 0 && lang < languageCount ? lang : blank.lang,
    direct: settings(prefs.direct, true),
    voices,
    sel,
  };
}
