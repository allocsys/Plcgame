// WebAudio sound effects (#253, plan.md 6.10): short synthesized tones, so
// there are no audio files to bundle or load. The context is created in
// unlock() (a user gesture) and a sound only plays once it is running; a
// missing, suspended or throwing WebAudio never reaches the game. Each
// factory takes the context maker as an argument so tests can pass a fake.
import type { AudioAdapter } from "./types.ts";

export interface ParamLike {
  setValueAtTime(value: number, time: number): unknown;
  linearRampToValueAtTime(value: number, time: number): unknown;
}
export interface NodeLike {
  connect(destination: unknown): unknown;
}
export interface OscillatorLike extends NodeLike {
  type: string;
  frequency: ParamLike;
  start(time: number): void;
  stop(time: number): void;
}
export interface GainLike extends NodeLike {
  gain: ParamLike;
}
// The slice of AudioContext the adapter needs.
export interface AudioContextLike {
  readonly currentTime: number;
  readonly state: string;
  readonly destination: unknown;
  resume(): Promise<void>;
  createOscillator(): OscillatorLike;
  createGain(): GainLike;
}

interface Tone {
  freq: number;
  ms: number;
  // Seconds after the sound starts; default 0.
  at?: number;
  type?: string;
  gain?: number;
  // Glide to this frequency by the end of the tone.
  slideTo?: number;
}

const MASTER = 0.5;
// The same sound twice inside this many seconds plays once (event bursts).
const MIN_GAP_S = 0.05;

export const SOUNDS: Readonly<Record<string, readonly Tone[]>> = {
  done: [{ freq: 520, ms: 70, type: "triangle" }, { freq: 780, ms: 110, at: 0.07, type: "triangle" }],
  pickup: [{ freq: 880, ms: 60, gain: 0.1 }],
  fail: [{ freq: 180, ms: 140, type: "square", gain: 0.08, slideTo: 120 }],
  fire: [{ freq: 110, ms: 260, type: "sawtooth", gain: 0.08, slideTo: 320 }],
  low: [{ freq: 330, ms: 120, type: "triangle" }, { freq: 330, ms: 120, at: 0.18, type: "triangle" }],
  danger: [
    { freq: 520, ms: 130, type: "square", gain: 0.1 },
    { freq: 390, ms: 130, at: 0.15, type: "square", gain: 0.1 },
    { freq: 520, ms: 130, at: 0.3, type: "square", gain: 0.1 },
  ],
  death: [{ freq: 400, ms: 700, type: "sine", gain: 0.2, slideTo: 80 }],
  notice: [{ freq: 660, ms: 90 }, { freq: 990, ms: 160, at: 0.1 }],
};

export function browserAudioContext(): AudioContextLike | null {
  const host = globalThis as unknown as {
    AudioContext?: new () => AudioContextLike;
    webkitAudioContext?: new () => AudioContextLike;
  };
  const Ctor = host.AudioContext ?? host.webkitAudioContext;
  return Ctor ? new Ctor() : null;
}

export function createWebAudioAdapter(
  makeContext: () => AudioContextLike | null = browserAudioContext,
): AudioAdapter {
  let ctx: AudioContextLike | null = null;
  let failed = false;
  let muted = false;
  const lastAt = new Map<string, number>();

  const ensure = (): AudioContextLike | null => {
    if (ctx || failed) return ctx;
    try {
      ctx = makeContext();
    } catch {
      ctx = null;
    }
    if (!ctx) failed = true;
    return ctx;
  };

  const playTone = (c: AudioContextLike, tone: Tone, t0: number): void => {
    const osc = c.createOscillator();
    const gain = c.createGain();
    const start = t0 + (tone.at ?? 0);
    const end = start + tone.ms / 1000;
    osc.type = tone.type ?? "sine";
    osc.frequency.setValueAtTime(tone.freq, start);
    if (tone.slideTo !== undefined) osc.frequency.linearRampToValueAtTime(tone.slideTo, end);
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.linearRampToValueAtTime((tone.gain ?? 0.15) * MASTER, start + 0.01);
    gain.gain.linearRampToValueAtTime(0.0001, end);
    osc.connect(gain);
    gain.connect(c.destination);
    osc.start(start);
    osc.stop(end + 0.02);
  };

  return {
    unlock: () => {
      const c = ensure();
      if (c && c.state !== "running") void c.resume().catch(() => undefined);
    },
    play: async (name) => {
      if (muted || !ctx || ctx.state !== "running") return;
      if (!Object.hasOwn(SOUNDS, name)) return;
      const tones = SOUNDS[name];
      if (!tones) return;
      const t0 = ctx.currentTime;
      const last = lastAt.get(name);
      if (last !== undefined && t0 - last < MIN_GAP_S) return;
      lastAt.set(name, t0);
      try {
        for (const tone of tones) playTone(ctx, tone, t0);
      } catch {
        // Sound is decoration; a refusing platform is not an error.
      }
    },
    setMuted: (next) => {
      muted = next;
    },
    isMuted: () => muted,
  };
}
