// WebAudio adapter (#253) with a fake context, and the event-to-sound map.
import assert from "node:assert/strict";
import { test } from "node:test";
import { createWebAudioAdapter, SOUNDS } from "../../src/platform/audio.ts";
import type { AudioContextLike } from "../../src/platform/audio.ts";
import { playEventSounds, soundForEvent } from "../../src/platform/sounds.ts";
import type { SimEvent } from "../../src/sim/events.ts";

interface FakeContext extends AudioContextLike {
  oscillators: { type: string; started: number[]; stopped: number[] }[];
  resumed: number;
  now: number;
  running: boolean;
}

function fakeContext(running = true): FakeContext {
  const param = { setValueAtTime: () => undefined, linearRampToValueAtTime: () => undefined };
  const ctx = {
    oscillators: [] as FakeContext["oscillators"],
    resumed: 0,
    now: 0,
    running,
    destination: {},
    get currentTime() {
      return ctx.now;
    },
    get state() {
      return ctx.running ? "running" : "suspended";
    },
    resume: () => {
      ctx.resumed += 1;
      ctx.running = true;
      return Promise.resolve();
    },
    createOscillator: () => {
      const record = { type: "", started: [] as number[], stopped: [] as number[] };
      ctx.oscillators.push(record);
      return {
        set type(value: string) {
          record.type = value;
        },
        get type() {
          return record.type;
        },
        frequency: param,
        connect: () => undefined,
        start: (t: number) => record.started.push(t),
        stop: (t: number) => record.stopped.push(t),
      };
    },
    createGain: () => ({ gain: param, connect: () => undefined }),
  };
  return ctx;
}

test("nothing plays before unlock creates the context", async () => {
  const ctx = fakeContext();
  const audio = createWebAudioAdapter(() => ctx);
  await audio.play("done");
  assert.equal(ctx.oscillators.length, 0);
});

test("after unlock a sound starts one oscillator per tone", async () => {
  const ctx = fakeContext();
  const audio = createWebAudioAdapter(() => ctx);
  audio.unlock();
  await audio.play("done");
  assert.equal(ctx.oscillators.length, SOUNDS["done"]?.length);
  assert.ok(ctx.oscillators.every((osc) => osc.started.length === 1 && osc.stopped.length === 1));
});

test("a suspended context is resumed by unlock and plays once running", async () => {
  const ctx = fakeContext(false);
  const audio = createWebAudioAdapter(() => ctx);
  audio.unlock();
  await Promise.resolve();
  assert.equal(ctx.resumed, 1);
  await audio.play("pickup");
  assert.equal(ctx.oscillators.length, 1);
});

test("muted, unknown and burst sounds make no extra oscillators", async () => {
  const ctx = fakeContext();
  const audio = createWebAudioAdapter(() => ctx);
  audio.unlock();
  audio.setMuted(true);
  assert.equal(audio.isMuted(), true);
  await audio.play("pickup");
  assert.equal(ctx.oscillators.length, 0);
  audio.setMuted(false);
  await audio.play("no-such-sound");
  await audio.play("__proto__");
  assert.equal(ctx.oscillators.length, 0);
  await audio.play("pickup");
  await audio.play("pickup"); // same instant: throttled
  assert.equal(ctx.oscillators.length, 1);
  ctx.now = 1;
  await audio.play("pickup");
  assert.equal(ctx.oscillators.length, 2);
});

test("a missing or throwing WebAudio never throws", async () => {
  const none = createWebAudioAdapter(() => null);
  none.unlock();
  await none.play("done");
  const throwing = createWebAudioAdapter(() => {
    throw new Error("no audio");
  });
  throwing.unlock();
  await throwing.play("done");
  const broken = fakeContext();
  broken.createOscillator = () => {
    throw new Error("refused");
  };
  const audio = createWebAudioAdapter(() => broken);
  audio.unlock();
  await audio.play("done");
});

test("only the hero's own events make sounds", () => {
  const done: SimEvent = { type: "actionCompleted", actor: 1, action: "chop", target: null };
  assert.equal(soundForEvent(done, 1), "done");
  assert.equal(soundForEvent(done, 2), null);
  assert.equal(soundForEvent({ type: "fireLit", actor: 2, entity: 9 }, 1), "fire");
  assert.equal(soundForEvent({ type: "woke", actor: 1, reason: "danger" }, 1), "danger");
  assert.equal(soundForEvent({ type: "woke", actor: 1, reason: "rested" }, 1), null);
  assert.equal(soundForEvent({ type: "arrived", actor: 1, x: 0, y: 0 }, 1), null);
});

test("every sound name the event map returns exists in the table", () => {
  const events: SimEvent[] = [
    { type: "actionCompleted", actor: 1, action: "chop", target: null },
    { type: "itemGained", actor: 1, item: "wood", count: 1 },
    { type: "actionFailed", actor: 1, action: "chop", target: null, reason: "x" },
    { type: "interactFailed", actor: 1, target: 2, reason: "x" },
    { type: "needLow", actor: 1, need: "food", value: 10 },
    { type: "woke", actor: 1, reason: "danger" },
    { type: "fireLit", actor: 1, entity: 2 },
    { type: "gameOver", via: "x", cause: "y" },
    { type: "newcomerArrived", name: "A", arrival: "raft" },
  ];
  for (const event of events) {
    const sound = soundForEvent(event, 1);
    assert.ok(sound && Object.hasOwn(SOUNDS, sound), `${event.type} -> ${String(sound)}`);
  }
});

test("playEventSounds plays each mapped event", () => {
  const played: string[] = [];
  const audio = {
    unlock: () => undefined,
    play: (name: string) => {
      played.push(name);
      return Promise.resolve();
    },
    setMuted: () => undefined,
    isMuted: () => false,
  };
  playEventSounds(audio, [
    { type: "itemGained", actor: 1, item: "wood", count: 1 },
    { type: "arrived", actor: 1, x: 0, y: 0 },
    { type: "fireLit", actor: 1, entity: 2 },
  ], 1);
  assert.deepEqual(played, ["pickup", "fire"]);
});
