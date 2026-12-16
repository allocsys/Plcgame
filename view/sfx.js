// Sound effects: tiny WebAudio synth, no audio files. Browser: globalThis.Sfx. Node: module.exports (cues and kindFor are pure).
(function () {
  "use strict";
  // Each cue is a list of [frequency Hz, start s, length s, wave, gain].
  const CUES = {
    good:  [[523, 0, 0.12, "triangle", 0.18], [659, 0.1, 0.12, "triangle", 0.18], [784, 0.2, 0.22, "triangle", 0.18]],
    bad:   [[196, 0, 0.18, "sawtooth", 0.12], [147, 0.14, 0.3, "sawtooth", 0.12]],
    hit:   [[110, 0, 0.12, "square", 0.14], [82, 0.05, 0.16, "square", 0.12]],
    level: [[392, 0, 0.1, "triangle", 0.18], [494, 0.09, 0.1, "triangle", 0.18], [587, 0.18, 0.1, "triangle", 0.18], [784, 0.27, 0.3, "triangle", 0.2]],
    win:   [[523, 0, 0.15, "triangle", 0.2], [659, 0.15, 0.15, "triangle", 0.2], [784, 0.3, 0.15, "triangle", 0.2], [1047, 0.45, 0.5, "triangle", 0.22]]
  };
  // Which cue a log line deserves (class string and text as game.js logs them), or null for silence.
  function kindFor(cls, text) {
    const c = String(cls || ""), t = String(text || "");
    if (/Level \d+!/.test(t)) return "level";
    if (/^⚔/.test(t)) return "hit";
    if (/\bdice\b/.test(c) && /\bok\b/.test(c)) return "good";
    if (/\bdice\b/.test(c) && /\bno\b/.test(c)) return "bad";
    if (/\berr\b/.test(c)) return "bad";
    return null;
  }
  let ctx = null, on = true;
  const enabled = () => on;
  const setEnabled = v => { on = !!v; };
  function play(kind) {
    if (!on || !CUES[kind] || typeof window === "undefined") return false;
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return false;
      ctx = ctx || new AC();
      if (ctx.state === "suspended") ctx.resume();
      const t0 = ctx.currentTime;
      for (const [f, at, len, wave, g] of CUES[kind]) {
        const o = ctx.createOscillator(), v = ctx.createGain();
        o.type = wave; o.frequency.value = f;
        v.gain.setValueAtTime(0.0001, t0 + at);
        v.gain.exponentialRampToValueAtTime(g, t0 + at + 0.01);
        v.gain.exponentialRampToValueAtTime(0.0001, t0 + at + len);
        o.connect(v); v.connect(ctx.destination);
        o.start(t0 + at); o.stop(t0 + at + len + 0.02);
      }
      return true;
    } catch { return false; }
  }
  const api = { CUES, kindFor, play, enabled, setEnabled };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else globalThis.Sfx = api;
})();
