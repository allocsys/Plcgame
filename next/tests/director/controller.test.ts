// Director controller (S5-T1/T2): call cap with no carry-over,
// fallback covering dawn + big events, summary size cap, and a
// slow/failed/malformed provider never blocking the sim.
import assert from "node:assert/strict";
import { test } from "node:test";
import { callStatus, createDirectorController } from "../../src/director/controller.ts";
import { fallbackBatch, fallbackDirector } from "../../src/director/fallback.ts";
import { SUMMARY_MAX_CHARS, buildSummary } from "../../src/director/summary.ts";
import type { BeatBatch, Director, DirectorSummary } from "../../src/director/types.ts";
import { cleanDirector, validateBeats } from "../../src/rules/beats.ts";
import { STEPS_PER_DAY } from "../../src/rules/time-scale.ts";
import type { Command } from "../../src/sim/commands.ts";
import type { SimEvent } from "../../src/sim/events.ts";
import type { SimState } from "../../src/sim/state.ts";
import { createState } from "../../src/sim/state.ts";
import { step } from "../../src/sim/step.ts";

const flush = async (): Promise<void> => {
  for (let i = 0; i < 5; i++) await new Promise((resolve) => setTimeout(resolve, 0));
};

interface Harness {
  state: SimState;
  queue: Command[];
  events: SimEvent[];
  run(steps?: number): SimEvent[];
}

function harness(seed = 42): Harness {
  const state = createState(seed);
  const queue: Command[] = [];
  const events: SimEvent[] = [];
  return {
    state, queue, events,
    run(steps = 1) {
      const out: SimEvent[] = [];
      for (let i = 0; i < steps; i++) {
        const landed = step(state, queue.splice(0));
        out.push(...landed);
        events.push(...landed);
      }
      return out;
    },
  };
}

function controller(h: Harness, director: Director | null, timeoutMs?: number) {
  return createDirectorController({
    director, timeoutMs,
    enqueue: (command) => h.queue.push(command),
    getState: () => h.state,
  });
}

test("summary is compact and size-capped however big the state", () => {
  const state = createState(42);
  const hero = state.actors[0] as NonNullable<SimState["actors"][number]>;
  hero.name = "A".repeat(500);
  for (let i = 0; i < 40; i++) hero.inv[`item${i}`] = 99;
  hero.inv.berries = 5;
  const summary = buildSummary(state, {
    reason: "dawn",
    recentEvents: Array.from({ length: 30 }, () => "x".repeat(500)),
  });
  assert.ok(JSON.stringify(summary).length <= SUMMARY_MAX_CHARS,
    `summary is ${JSON.stringify(summary).length} chars`);
  assert.equal(summary.day, 1);
  assert.equal(summary.season, "spring");
  assert.equal(summary.weather, "clear");
  assert.equal(summary.partySize, 1);
  assert.ok(summary.foodTotal >= 5);
  assert.ok(Object.keys(summary.stocks).length <= 12);
  assert.ok(summary.recentEvents.length <= 8);
});

test("fallback table is deterministic and covers dawn and big events", async () => {
  const state = createState(42);
  for (const day of [1, 3, 10, 35, 65, 95]) {
    state.step = (day - 1) * STEPS_PER_DAY;
    for (const reason of ["dawn", "bigEvent"] as const) {
      const summary = buildSummary(state, { reason, bigEvent: "death" });
      const batch = fallbackBatch(summary);
      assert.deepEqual(fallbackBatch(summary), batch, "same summary, same story");
      assert.ok(batch.narration, "narration line");
      assert.ok(batch.beats.length >= 2, `${reason} day ${day} beats`);
      const { dropped } = validateBeats(batch.beats, { step: state.step });
      assert.deepEqual(dropped, [], `${reason} day ${day}: ${JSON.stringify(dropped)}`);
      if (reason === "dawn") {
        assert.ok(batch.beats.some((beat) => beat.kind === "weatherOmen"));
      }
    }
  }
  // Hungry party: the dawn batch brings a windfall.
  state.step = 0;
  const hungry = buildSummary(state, { reason: "dawn" });
  hungry.foodTotal = 0;
  assert.ok(fallbackBatch(hungry).beats.some((beat) => beat.kind === "resourceWindfall"));
  // Behind the interface, async-shaped.
  const viaInterface = await fallbackDirector.plan(hungry);
  assert.deepEqual(viaInterface, fallbackBatch(hungry));
});

test("no director: fallback dawn batch lands in journal and state", async () => {
  const h = harness();
  const director = controller(h, null);
  director.tick([]);
  await flush();
  const events = h.run(2);
  assert.ok(events.some((e) => e.type === "directorCall" && e.slot === "dawn"));
  assert.ok(events.some((e) => e.type === "narration"));
  assert.ok(h.state.director.journal.length >= 1);
  assert.ok(h.state.director.beats.length >= 1, "dusk beats pending");
  assert.deepEqual(callStatus(h.state), { day: 1, dawnUsed: true, eventUsed: false, total: 1 });
  // Ticking again the same day does not re-call.
  director.tick([]);
  await flush();
  assert.equal(h.queue.length, 0);
});

test("cap: dawn + one big-event reserve, later events use fallback, no carry-over", async () => {
  const h = harness();
  let calls = 0;
  const fake: Director = {
    name: "fake",
    plan(summary: DirectorSummary): Promise<BeatBatch> {
      calls += 1;
      return Promise.resolve({
        narration: `call ${calls} (${summary.reason})`,
        beats: [{ kind: "narration", trigger: { kind: "now" }, narration: `beat ${calls}` }],
      });
    },
  };
  const director = controller(h, fake);
  const death: SimEvent = { type: "actorDied", actor: 99, cause: "hunger" };
  director.tick([]); // dawn
  await flush();
  h.run(2);
  assert.equal(calls, 1);
  director.tick([]); // same day, dawn spent
  await flush();
  assert.equal(calls, 1);
  director.tick([death]); // reserve
  await flush();
  h.run(2);
  assert.equal(calls, 2);
  assert.equal(callStatus(h.state).total, 2);
  const journalBefore = h.state.director.journal.length;
  director.tick([death]); // reserve spent: fallback, no provider call
  await flush();
  h.run(2);
  assert.equal(calls, 2, "later big event must not call the provider");
  assert.ok(h.state.director.journal.length > journalBefore, "fallback narration landed");
  // Next day: both slots fresh (unused reserve never stacks, and
  // a spent day does not borrow from tomorrow either).
  h.state.step += STEPS_PER_DAY;
  assert.deepEqual(callStatus(h.state), { day: 2, dawnUsed: false, eventUsed: false, total: 0 });
  director.tick([]);
  await flush();
  h.run(2);
  assert.equal(calls, 3, "new day, new dawn call");
  director.tick([death]);
  await flush();
  h.run(2);
  assert.equal(calls, 4, "new day, new reserve");
});

test("a slow director never blocks the sim; its batch lands when ready", async () => {
  const h = harness();
  let release: (batch: BeatBatch) => void = () => undefined;
  const slow: Director = {
    name: "slow",
    plan: () => new Promise<BeatBatch>((resolve) => { release = resolve; }),
  };
  const director = controller(h, slow);
  director.tick([]);
  assert.equal(director.pending, true);
  const before = h.state.step;
  h.run(200); // the world keeps turning while the provider thinks
  assert.equal(h.state.step, before + 200);
  assert.equal(h.state.director.journal.length, 0);
  release({
    narration: "At last, the story.",
    beats: [{ kind: "narration", trigger: { kind: "now" }, narration: "Slow beat." }],
  });
  await flush();
  assert.equal(director.pending, false);
  h.run(2);
  assert.ok(h.state.director.journal.some((entry) => entry.text === "At last, the story."));
  assert.ok(h.state.director.journal.some((entry) => entry.text === "Slow beat."));
});

test("timeout and failure fall back; a late answer is ignored", async () => {
  const h = harness();
  let release: (batch: BeatBatch) => void = () => undefined;
  const slow: Director = {
    name: "slow",
    plan: () => new Promise<BeatBatch>((resolve) => { release = resolve; }),
  };
  const director = controller(h, slow, 5);
  director.tick([]);
  await new Promise((resolve) => setTimeout(resolve, 30));
  await flush();
  h.run(2);
  assert.ok(h.state.director.journal.length >= 1, "fallback covered the timeout");
  release({ narration: "LATE", beats: [] });
  await flush();
  h.run(2);
  assert.ok(!h.state.director.journal.some((entry) => entry.text === "LATE"));

  const h2 = harness();
  const broken: Director = {
    name: "broken",
    plan: () => Promise.reject(new Error("no network")),
  };
  controller(h2, broken).tick([]);
  await flush();
  h2.run(2);
  assert.ok(h2.state.director.journal.length >= 1, "fallback covered the failure");
  assert.ok(h2.state.director.beats.length >= 1);
});

test("malformed provider output drops with events and falls back", async () => {
  const h = harness();
  const malformed: Director = {
    name: "malformed",
    plan: () => Promise.resolve({
      beats: [
        { kind: "meteor", trigger: { kind: "now" } },
        { kind: "resourceWindfall", trigger: { kind: "now" }, params: { item: "berries", count: 99 } },
      ],
    } as BeatBatch),
  };
  controller(h, malformed).tick([]);
  await flush();
  const events = h.run(2);
  assert.equal(events.filter((e) => e.type === "beatDropped").length, 2);
  assert.ok(h.state.director.journal.length >= 1, "fallback narration landed");
  assert.ok(h.state.director.beats.length >= 1, "fallback beats pending");

  // Partially malformed: the good beat is kept.
  const h2 = harness();
  const partial: Director = {
    name: "partial",
    plan: () => Promise.resolve({
      narration: "Mostly fine.",
      beats: [
        { kind: "meteor", trigger: { kind: "now" } },
        { kind: "narration", trigger: { kind: "now" }, narration: "Kept beat." },
      ],
    } as BeatBatch),
  };
  controller(h2, partial).tick([]);
  await flush();
  const events2 = h2.run(2);
  assert.equal(events2.filter((e) => e.type === "beatDropped").length, 1);
  assert.ok(h2.state.director.journal.some((entry) => entry.text === "Kept beat."));
});

test("a big event during an in-flight call waits for the reserve; a second one falls back", async () => {
  const h = harness();
  const calls: DirectorSummary[] = [];
  let release: (batch: BeatBatch) => void = () => undefined;
  const slow: Director = {
    name: "slow",
    plan: (summary) => {
      calls.push(summary);
      return new Promise<BeatBatch>((resolve) => { release = resolve; });
    },
  };
  const director = controller(h, slow);
  const death: SimEvent = { type: "actorDied", actor: 99, cause: "hunger" };
  director.tick([]);
  h.run(2);
  director.tick([death]);
  assert.equal(calls.length, 1, "no second call while dawn is in flight");
  assert.equal(h.queue.length, 0, "held for the reserve, no fallback yet");
  director.tick([death]);
  assert.ok(h.queue.some((c) => c.kind === "narrate" && c.source === "fallback"));
  h.run(2);
  release({ narration: "Dawn.", beats: [] });
  await flush();
  director.tick([]);
  assert.equal(calls.length, 2, "held event takes the reserve call");
  assert.equal(calls[1]?.reason, "bigEvent");
});

test("a held big event whose day ends gets a fallback beat", async () => {
  const h = harness();
  let release: (batch: BeatBatch) => void = () => undefined;
  const slow: Director = {
    name: "slow",
    plan: () => new Promise<BeatBatch>((resolve) => { release = resolve; }),
  };
  const director = controller(h, slow);
  director.tick([]);
  h.run(2);
  director.tick([{ type: "actorDied", actor: 99, cause: "hunger" }]);
  h.state.step += STEPS_PER_DAY;
  release({ narration: "Too late.", beats: [] });
  await flush();
  director.tick([]);
  assert.ok(h.queue.some((c) => c.kind === "narrate" && c.source === "fallback"));
  assert.ok(h.queue.some((c) => c.kind === "directorCall" && c.slot === "dawn"));
});

test("reload mid-flight: the claimed slot gets the fallback once, with no new call", async () => {
  const h = harness();
  let calls = 0;
  const hang: Director = {
    name: "hang",
    plan: () => { calls += 1; return new Promise<BeatBatch>(() => undefined); },
  };
  controller(h, hang, 50).tick([]);
  h.run(2);
  assert.equal(h.state.director.dawnOpen, true);
  h.state.director = cleanDirector(JSON.parse(JSON.stringify(h.state.director)), h.state.step);
  const reloaded = controller(h, hang, 50);
  reloaded.tick([]);
  assert.equal(calls, 1);
  assert.ok(h.queue.some((c) => c.kind === "narrate" && c.source === "fallback"));
  h.run(2);
  assert.equal(h.state.director.dawnOpen, false);
  assert.ok(h.state.director.beats.length >= 1);
  controller(h, hang, 50).tick([]);
  assert.equal(h.queue.length, 0, "a settled slot is not covered again");
  await new Promise((resolve) => setTimeout(resolve, 80));
});

function fakeVisibility(initial = true) {
  let visible = initial;
  const listeners = new Set<(visible: boolean) => void>();
  return {
    isVisible: (): boolean => visible,
    onChange(listener: (visible: boolean) => void): () => void {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    set(next: boolean): void {
      visible = next;
      for (const listener of [...listeners]) listener(next);
    },
    count: (): number => listeners.size,
  };
}

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

test("the call timeout counts visible time only (#251)", async () => {
  const h = harness();
  const vis = fakeVisibility();
  const hang: Director = {
    name: "hang",
    plan: () => new Promise<BeatBatch>(() => undefined),
  };
  const director = createDirectorController({
    director: hang, timeoutMs: 60, visibility: vis,
    enqueue: (command) => h.queue.push(command),
    getState: () => h.state,
  });
  director.tick([]);
  vis.set(false);
  await sleep(150); // well past the timeout, but all of it hidden
  assert.equal(director.pending, true, "hidden time does not count");
  h.run(2);
  assert.equal(h.state.director.journal.length, 0, "no fallback while hidden");
  vis.set(true);
  await sleep(150);
  await flush();
  assert.equal(director.pending, false);
  h.run(2);
  assert.ok(h.state.director.journal.length >= 1, "fallback once visible time ran out");
  assert.equal(vis.count(), 0, "visibility listener released");
});

test("a call started while hidden waits to be shown; an answer still lands (#251)", async () => {
  const h = harness();
  const vis = fakeVisibility(false);
  let release: (batch: BeatBatch) => void = () => undefined;
  const slow: Director = {
    name: "slow",
    plan: () => new Promise<BeatBatch>((resolve) => { release = resolve; }),
  };
  const director = createDirectorController({
    director: slow, timeoutMs: 20, visibility: vis,
    enqueue: (command) => h.queue.push(command),
    getState: () => h.state,
  });
  director.tick([]);
  await sleep(80);
  assert.equal(director.pending, true, "no clock runs while hidden");
  release({ narration: "Hidden answer.", beats: [] });
  await flush();
  assert.equal(director.pending, false);
  h.run(2);
  assert.ok(h.state.director.journal.some((entry) => entry.text === "Hidden answer."));
  assert.equal(vis.count(), 0, "visibility listener released");
});
