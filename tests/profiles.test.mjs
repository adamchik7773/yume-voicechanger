import test from "node:test";
import assert from "node:assert/strict";
import { base, findVoice, presetName, presets, restore } from "../web/profiles.js";

const voice = { name: "First", model: "C:\\Folder\\First.pth", fav: true };

test("a missing record cannot silently select a different voice", () => {
  const voices = [null, voice, { name: "Next", model: "next.pth" }];
  assert.equal(restore({ voices, sel: 1 }, 4).sel, 0);
  assert.equal(restore({ voices, sel: 0 }, 4).sel, -1);
});

test("paths compare without case and slash differences", () => {
  assert.equal(findVoice([voice], "c:/folder/FIRST.PTH"), 0);
  assert.equal(findVoice([voice], "c:/other/FIRST.PTH"), -1);
});

test("a malformed name recovers from the filename without losing settings", () => {
  const voices = [{ ...voice, name: 7, gain: 0, index: 42, block: 480 }];
  const first = restore({ voices, sel: 0, rpc: false }, 4);
  assert.equal(first.voices[0].name, "First");
  assert.equal(first.voices[0].index, "");
  assert.equal(first.voices[0].block, 480);
  assert.equal(first.voices[0].gain, 0);
  assert.ok(first.voices[0].fav);
  assert.equal(first.rpc, false);
});

test("original mode cannot inherit a model or out-of-range controls", () => {
  const direct = { ...voice, gain: 999, block: 30, pitch: -3 };
  const prefs = restore({ voices: [], direct, lang: -1 }, 4);
  assert.deepEqual(prefs.direct, { ...base, pitch: -3, block: 40 });
  assert.equal(prefs.lang, 1);
});

test("old profiles have no processing enabled", () => {
  const { direct, voices } = restore({ voices: [voice] }, 4);
  for (const item of [direct, ...voices]) {
    assert.equal(presetName(item), "natural");
    assert.equal(item.trim, 0);
    assert.equal(item.crossfade, 20);
  }
});

test("voice processing is isolated and survives a save cycle", () => {
  const one = { ...voice, ...presets.speech, trim: 7, crossfade: 35, pitch: -6 };
  const two = { name: "Other", model: "next.pth", ...presets.bright, f0Min: 85 };
  const saved = JSON.stringify({ voices: [one, two], sel: 1, direct: presets.warm });
  const result = restore(JSON.parse(saved), 4);
  assert.equal(presetName(result.voices[0]), "speech");
  assert.equal(presetName(result.voices[1]), "bright");
  assert.equal(presetName(result.direct), "warm");
  assert.equal(result.voices[0].crossfade, 35);
  assert.equal(result.voices[1].f0Min, 85);
  assert.equal(result.voices[0].trim, 7);
  assert.equal(result.voices[0].pitch, -6);
});

test("bad values fall back per control, not per profile", () => {
  const bad = { ...voice, release: 199, smooth: 80, trim: 2, ceiling: 4, bass: 7 };
  const item = restore({ voices: [bad] }, 4).voices[0];
  assert.equal(item.release, base.release);
  assert.equal(item.smooth, base.smooth);
  assert.equal(item.ceiling, base.ceiling);
  assert.equal(item.trim, 2);
  assert.equal(item.bass, 7);
  assert.equal(presetName(item), undefined);
});

test("new installs are quiet without changing saved sound preferences", () => {
  assert.equal(restore(null, 4).sound, false);
  assert.equal(restore({}, 4).sound, false);
  assert.equal(restore({ voices: [], sound: false }, 4).sound, false);
  assert.equal(restore({ voices: [], sound: true }, 4).sound, true);
});

test("engine start and stop do not create an AudioContext", async () => {
  const { tap } = await import("../web/sound.js");
  let calls = 0;
  globalThis.window = globalThis;
  globalThis.AudioContext = class {
    constructor() { calls++; }
  };
  try {
    for (const live of [false, true]) {
      tap({ classList: { contains: (c) => c === "switch" }, closest: () => live });
    }
    assert.equal(calls, 0);
  } finally {
    delete globalThis.AudioContext;
    delete globalThis.window;
  }
});

test("legacy button sounds are silent until enabled again", () => {
  const legacy = restore({ voices: [], sound: true }, 4);
  assert.equal(legacy.sound, true);
  assert.equal(legacy.uiSound, false);
  const enabled = restore({ ...legacy, uiSound: true }, 4);
  assert.equal(enabled.uiSound, true);
  assert.equal(restore(null, 4).uiSound, false);
});
