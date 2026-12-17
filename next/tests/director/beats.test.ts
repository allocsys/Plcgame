// Beat schema, scheduler and effects (S5-T1/T2): malformed beats
// drop with reasons/events, beats fire on the sim clock and on
// event triggers, effects stay inside engine bounds, and beats in
// state hash/save deterministically.
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  duskStep, dawnStep, validateBeats,
} from "../../src/rules/beats.ts";
import { STEPS_PER_DAY } from "../../src/rules/time-scale.ts";
import { WEATHER, weatherOfDay } from "../../src/rules/weather.ts";
import type { Command } from "../../src/sim/commands.ts";
import type { SimEvent } from "../../src/sim/events.ts";
import { hashState } from "../../src/sim/hash.ts";
import { parseSave, serializeSave } from "../../src/sim/save.ts";
import type { SimState } from "../../src/sim/state.ts";
import { createState } from "../../src/sim/state.ts";
import { step } from "../../src/sim/step.ts";
import { eventMessage, journalModel } from "../../src/ui/model.ts";

function schedule(state: SimState, beats: unknown, source = "test"): SimEvent[] {
  return step(state, [{ kind: "scheduleBeats", beats, source } as Command]);
}
function fired(events: SimEvent[]): Extract<SimEvent, { type: "beatFired" }>[] {
  return events.filter((e): e is Extract<SimEvent, { type: "beatFired" }> =>
    e.type === "beatFired");
}

test("validation drops malformed beats with reasons, keeps good ones", () => {
  const ctx = { step: 100, source: "test" };
  const cases: [unknown, RegExp][] = [
    [{ kind: "meteor", trigger: { kind: "now" } }, /unknown beat kind/],
    [{ kind: "dream", trigger: { kind: "whenever" } }, /unknown trigger/],
    [{ kind: "dream", trigger: { kind: "atStep", step: 50 } }, /already past/],
    [{ kind: "dream", trigger: { kind: "atStep", step: 100 + 3 * STEPS_PER_DAY } }, /horizon/],
    [{ kind: "dream", trigger: { kind: "dawn", day: 1 } }, /already past/],
    [{ kind: "dream", trigger: { kind: "dusk", day: 9 } }, /not today or tomorrow/],
    [{ kind: "resourceWindfall", trigger: { kind: "now" }, params: { item: "unobtanium", count: 1 } }, /unknown item/],
    [{ kind: "resourceWindfall", trigger: { kind: "now" }, params: { item: "torch", count: 1 } }, /cannot arrive/],
    [{ kind: "resourceWindfall", trigger: { kind: "now" }, params: { item: "berries", count: 99 } }, /out of range/],
    [{ kind: "resourceWindfall", trigger: { kind: "now" }, params: { item: "berries", count: 0 } }, /out of range/],
    [{ kind: "animalMigration", trigger: { kind: "now" }, params: { species: "dragon", count: 1 } }, /unknown species/],
    [{ kind: "animalMigration", trigger: { kind: "now" }, params: { species: "deer", count: 9 } }, /out of range/],
    [{ kind: "newcomerArrival", trigger: { kind: "now" }, params: { arrival: "portal" } }, /unknown arrival/],
    [{ kind: "dream", trigger: { kind: "now" }, params: { intensity: "huge" } }, /unknown dream/],
    [{ kind: "dream", trigger: { kind: "now" }, params: { mood: 100 } }, /unknown param/],
    [{ kind: "narration", trigger: { kind: "now" } }, /needs narration/],
    [{ kind: "dream", trigger: { kind: "now" }, narration: "x".repeat(281) }, /narration/],
    [{ kind: "dream", trigger: { kind: "bigEvent", step: 5 } }, /takes no step/],
    ["not a beat", /not an object/],
  ];
  for (const [beat, pattern] of cases) {
    const { beats, dropped } = validateBeats([beat], ctx);
    assert.equal(beats.length, 0, JSON.stringify(beat));
    assert.match(dropped[0]?.reason ?? "", pattern, JSON.stringify(beat));
  }
  const good = validateBeats([
    { kind: "weatherOmen", trigger: { kind: "dusk", day: 1 } },
    { kind: "dream", trigger: { kind: "dawn", day: 2 }, params: { intensity: "vivid" } },
    { kind: "resourceWindfall", trigger: { kind: "bigEvent" }, params: { item: "fish", count: 3 } },
  ], ctx);
  assert.equal(good.dropped.length, 0);
  assert.equal(good.beats.length, 3);
  assert.equal(good.beats[0]?.fireStep, duskStep(1));
  assert.equal(good.beats[1]?.fireStep, dawnStep(2));
  assert.equal(good.beats[2]?.fireStep, null);
  // Batch cap and duplicate ids.
  const many = validateBeats(
    Array.from({ length: 9 }, () => ({ kind: "dream", trigger: { kind: "now" } })), ctx);
  assert.equal(many.beats.length, 6);
  assert.equal(many.dropped.length, 3);
  const dup = validateBeats([
    { id: "a", kind: "dream", trigger: { kind: "now" } },
    { id: "a", kind: "dream", trigger: { kind: "now" } },
  ], ctx);
  assert.equal(dup.beats.length, 1);
  assert.match(dup.dropped[0]?.reason ?? "", /duplicate/);
  // A waiting newcomer makes another arrival impossible.
  const waiting = validateBeats(
    [{ kind: "newcomerArrival", trigger: { kind: "now" } }],
    { step: 0, newcomerWaiting: true });
  assert.match(waiting.dropped[0]?.reason ?? "", /already waiting/);
});

test("malformed beats drop through the command stream with events", () => {
  const state = createState(42);
  const events = schedule(state, [
    { kind: "meteor", trigger: { kind: "now" } },
    { kind: "narration", trigger: { kind: "now" }, narration: "The story begins." },
  ]);
  assert.ok(events.some((e) => e.type === "beatDropped" && e.kind === "meteor"));
  assert.ok(events.some((e) => e.type === "beatScheduled"));
  assert.deepEqual(fired(events).map((e) => e.narration), ["The story begins."]);
  assert.equal(state.director.journal[0]?.text, "The story begins.");
  assert.equal(state.director.beats.length, 0);
});

test("scheduler fires atStep, dusk and dawn beats on the sim clock", () => {
  const state = createState(7);
  schedule(state, [
    { id: "soon", kind: "narration", trigger: { kind: "atStep", step: 10 }, narration: "soon" },
    { id: "dusk", kind: "narration", trigger: { kind: "dusk", day: 1 }, narration: "dusk" },
    { id: "dawn2", kind: "narration", trigger: { kind: "dawn", day: 2 }, narration: "dawn" },
  ]);
  for (let i = 0; i < 9; i++) assert.equal(fired(step(state, [])).length, 0);
  assert.deepEqual(fired(step(state, [])).map((e) => e.beatId), ["soon"]);
  state.step = duskStep(1);
  assert.deepEqual(fired(step(state, [])).map((e) => e.beatId), ["dusk"]);
  state.step = dawnStep(2);
  assert.deepEqual(fired(step(state, [])).map((e) => e.beatId), ["dawn2"]);
  assert.equal(state.director.beats.length, 0);
});

test("event-trigger beats fire on big event, discovery and ship", () => {
  const state = createState(11);
  schedule(state, [
    { id: "after-ship", kind: "narration", trigger: { kind: "ship" }, narration: "after ship" },
    { id: "after-big", kind: "narration", trigger: { kind: "bigEvent" }, narration: "after big" },
    { id: "after-find", kind: "narration", trigger: { kind: "discovery" }, narration: "after find" },
  ]);
  assert.equal(fired(step(state, [])).length, 0);
  // A ship beat firing raises the ship trigger in the same step.
  const shipEvents = schedule(state, [
    { kind: "shipSighting", trigger: { kind: "now" }, params: { distance: "near" } },
  ]);
  assert.deepEqual(fired(shipEvents).map((e) => e.kind), ["shipSighting", "narration"]);
  assert.equal(state.director.shipSightings, 1);
  const big = step(state, [{ kind: "directorTrigger", trigger: "bigEvent" }]);
  assert.deepEqual(fired(big).map((e) => e.beatId), ["after-big"]);
  const find = step(state, [{ kind: "directorTrigger", trigger: "discovery" }]);
  assert.deepEqual(fired(find).map((e) => e.beatId), ["after-find"]);
});

test("unfired event beats expire with an event", () => {
  const state = createState(13);
  schedule(state, [{ id: "wait", kind: "dream", trigger: { kind: "bigEvent" } }]);
  state.step += STEPS_PER_DAY + 1;
  const events = step(state, []);
  assert.ok(events.some((e) => e.type === "beatExpired" && e.beatId === "wait"));
  assert.equal(state.director.beats.length, 0);
});

test("effects stay inside engine bounds", () => {
  const state = createState(99);
  const hero = state.actors[0] as NonNullable<SimState["actors"][number]>;
  hero.mood = 99;
  // Windfall lands as a ground item beside the hero, count as asked.
  const wind = schedule(state, [{
    kind: "resourceWindfall", trigger: { kind: "now" },
    params: { item: "berries", count: 3 },
  }]);
  assert.equal(fired(wind).length, 1);
  const ground = state.entities.find((e) => e.kind === "item" && e.item === "berries");
  assert.equal(ground?.count, 3);
  // Dream mood is the engine's number, clamped at 100.
  schedule(state, [{ kind: "dream", trigger: { kind: "now" }, params: { intensity: "vivid" } }]);
  assert.equal(hero.mood, 100);
  // Migration restocks a spent animal spot to its cap and revives it.
  const deer = state.entities.find((e) => e.kind === "animal" && e.species === "deer");
  assert.ok(deer);
  deer.animalMode = "gone";
  deer.stocks.hunt = { left: 0, atStep: state.step };
  schedule(state, [{
    kind: "animalMigration", trigger: { kind: "now" },
    params: { species: "deer", count: 1 },
  }]);
  assert.equal(deer.animalMode, "graze");
  assert.equal(deer.stocks.hunt?.left, 3);
  // The omen tells tomorrow's real sign, whatever was asked.
  const omen = schedule(state, [{ kind: "weatherOmen", trigger: { kind: "now" } }]);
  const sign = WEATHER[weatherOfDay(state.seed, 2)].sign.toLowerCase();
  assert.ok(fired(omen)[0]?.narration.includes(sign));
  // A newcomer beat is a request: someone arrives or the shore
  // stays empty, but the beat always resolves with narration.
  const arrival = schedule(state, [{
    kind: "newcomerArrival", trigger: { kind: "now" }, params: { arrival: "cave" },
  }]);
  assert.ok((fired(arrival)[0]?.narration.length ?? 0) > 0);
});

test("beats hash, save and reload deterministically", () => {
  const run = (withBeat: boolean): SimState => {
    const state = createState(1234);
    if (withBeat) {
      schedule(state, [
        { kind: "weatherOmen", trigger: { kind: "dusk", day: 1 } },
        { kind: "narration", trigger: { kind: "now" }, narration: "Day one." },
      ]);
      step(state, [{ kind: "directorCall", slot: "dawn" }]);
    }
    for (let i = 0; i < 50; i++) step(state, []);
    return state;
  };
  assert.equal(hashState(run(true)), hashState(run(true)));
  assert.notEqual(hashState(run(true)), hashState(run(false)));
  const state = run(true);
  const loaded = parseSave(serializeSave(state));
  assert.ok(loaded.ok);
  if (loaded.ok) {
    assert.deepEqual(loaded.state.director, state.director);
    assert.equal(hashState(loaded.state), hashState(state));
  }
  // An older save with no director field backfills cleanly.
  const envelope = JSON.parse(serializeSave(state)) as { state: Record<string, unknown> };
  delete envelope.state.director;
  const old = parseSave(JSON.stringify(envelope));
  assert.ok(old.ok);
  if (old.ok) assert.deepEqual(old.state.director.beats, []);
});

test("narration feed and journal model surface beat lines", () => {
  const state = createState(5);
  step(state, [{ kind: "narrate", text: "A line arrives.", source: "fallback" }]);
  const events = schedule(state, [
    { kind: "narration", trigger: { kind: "now" }, narration: "A beat fires." },
  ]);
  assert.equal(eventMessage({ type: "narration", text: "hi", source: "x" }), "hi");
  assert.equal(eventMessage(fired(events)[0] as SimEvent), "A beat fires.");
  assert.equal(eventMessage({ type: "beatDropped", kind: "x", reason: "y" }), null);
  const lines = journalModel(state, ["A line arrives.", "feed line"]);
  // Memory line (S5-T4) heads the journal, then entries, then feed.
  assert.match(lines[0] ?? "", /^Memory: Recent: Day 1: A line arrives\./);
  assert.deepEqual(lines.slice(1),
    ["Day 1 — A beat fires.", "Day 1 — A line arrives.", "feed line"]);
});
