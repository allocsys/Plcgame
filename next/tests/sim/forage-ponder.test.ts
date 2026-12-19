// FORAGE-1: the thinning berries come to mind once per spell, for a
// far-sighted person, in his own temperament.
import assert from "node:assert/strict";
import { test } from "node:test";
import { defaultStats } from "../../src/rules/bonds.ts";
import { cleanForageMind, ponderLine, startForageMind } from "../../src/rules/forage-mind.ts";
import { cleanMind, startMind } from "../../src/rules/mind.ts";
import { ticksToSteps } from "../../src/rules/time-scale.ts";
import type { SimEvent } from "../../src/sim/events.ts";
import { updateForagePonder } from "../../src/sim/forage-ponder.ts";
import type { ActorState, SimState } from "../../src/sim/state.ts";
import { createState } from "../../src/sim/state.ts";

function setup(int: number, traits: string[] = []): { state: SimState; hero: ActorState } {
  const state = createState(7);
  state.step = ticksToSteps(200);
  state.entities = state.entities.filter((e) =>
    e.kind !== "bench" && e.kind !== "shelter" && e.kind !== "garden");
  const hero = state.actors[0] as ActorState;
  hero.stats = { ...defaultStats(), int, intuition: int };
  hero.traits = traits;
  hero.tools = {};
  hero.inv = {};
  hero.skillXp = {};
  hero.background = "castaway";
  return { state, hero };
}

function pickClean(state: SimState): void {
  for (const e of state.entities) {
    if (e.stocks.forage) e.stocks.forage = { left: 0, atStep: state.step };
  }
}

const notes = (events: SimEvent[]): string[] =>
  events.flatMap((e) => (e.type === "note" ? [e.text] : []));

test("ponder: a fresh island with full bushes says nothing", () => {
  const { state } = setup(5);
  const events: SimEvent[] = [];
  updateForagePonder(state, events);
  assert.deepEqual(notes(events), []);
});

test("ponder: thinning berries come to mind once, and again after they regrow", () => {
  const { state, hero } = setup(5);
  pickClean(state);
  const first: SimEvent[] = [];
  updateForagePonder(state, first);
  assert.equal(notes(first).length, 1);
  assert.ok(notes(first)[0]?.startsWith(`${hero.name} thinks: `));
  assert.equal(hero.mind.forage.pondering, true);
  // Still thin an hour later: no second line.
  state.step += ticksToSteps(1);
  const again: SimEvent[] = [];
  updateForagePonder(state, again);
  assert.deepEqual(notes(again), []);
  // Four days on the patches have grown back: the thought clears.
  state.step += ticksToSteps(24 * 4);
  updateForagePonder(state, []);
  assert.equal(hero.mind.forage.pondering, false);
  // The next shortage speaks again.
  pickClean(state);
  const next: SimEvent[] = [];
  updateForagePonder(state, next);
  assert.equal(notes(next).length, 1);
});

test("ponder: only on the game hour, and a low-wisdom mind does not plan", () => {
  const { state } = setup(5);
  pickClean(state);
  state.step += 1;
  const off: SimEvent[] = [];
  updateForagePonder(state, off);
  assert.deepEqual(notes(off), []);
  const dull = setup(1);
  pickClean(dull.state);
  const events: SimEvent[] = [];
  updateForagePonder(dull.state, events);
  assert.deepEqual(notes(events), []);
  assert.equal(dull.hero.mind.forage.pondering, false);
});

test("ponder: words follow temperament and the source that suits him", () => {
  const plain = ponderLine([], "farther");
  const careful = ponderLine(["cautious"], "garden");
  const bold = ponderLine(["reckless"], "hunt");
  assert.notEqual(plain, careful);
  assert.notEqual(careful, bold);
  assert.ok(careful.includes("plan"));
  assert.ok(bold.includes("bolder"));
  assert.ok(ponderLine([], "fish").includes("fish"));
});

test("ponder: an old save without a forage mind loads clear, and a saved one persists", () => {
  assert.deepEqual(cleanForageMind(undefined), startForageMind());
  assert.deepEqual(cleanForageMind({ pondering: "yes" }), { pondering: false, memory: {} });
  assert.equal(cleanForageMind({ pondering: true }).pondering, true);
  const saved = { ...startMind(), forage: { pondering: true, memory: {} } };
  assert.equal(cleanMind(JSON.parse(JSON.stringify(saved))).forage.pondering, true);
  const old: Record<string, unknown> = JSON.parse(JSON.stringify(startMind()));
  delete old.forage;
  assert.equal(cleanMind(old).forage.pondering, false);
});
