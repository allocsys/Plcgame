import assert from "node:assert/strict";
import { test } from "node:test";
import { COLLAPSE_SUSPICION, STRAIN_COLLAPSE } from "../../src/rules/mind.ts";
import { COLLAPSE_STEPS } from "../../src/rules/needs.ts";
import { hashState } from "../../src/sim/hash.ts";
import type { ActorState, SimState } from "../../src/sim/state.ts";
import { createState } from "../../src/sim/state.ts";
import { step } from "../../src/sim/step.ts";

function strained(strain: number): { state: SimState; hero: ActorState } {
  const state = createState(41);
  const hero = state.actors[0] as ActorState;
  hero.needs.hunger = 100;
  hero.needs.thirst = 100;
  hero.needs.warmth = 100;
  hero.needs.energy = 100;
  hero.mind.strain = strain;
  return { state, hero };
}
const notes = (events: ReturnType<typeof step>): string[] =>
  events.flatMap((e) => e.type === "note" ? [e.text] : []);

test("strain collapse: at full strain he falls asleep where he stands, with a suspicion spike", () => {
  const { state, hero } = strained(STRAIN_COLLAPSE);
  hero.mind.suspicion = 10;
  const events = step(state, []);
  assert.equal(hero.asleep, true);
  assert.equal(hero.order, null);
  assert.ok(hero.collapseStepsLeft > 0 && hero.collapseStepsLeft <= COLLAPSE_STEPS);
  assert.ok(hero.mind.suspicion >= 10 + COLLAPSE_SUSPICION - 1, `suspicion ${hero.mind.suspicion}`);
  assert.ok(notes(events).some((t) => /falls asleep where he stands/.test(t)));
});

test("strain collapse: just under full strain he stays on his feet", () => {
  const { state, hero } = strained(STRAIN_COLLAPSE - 1);
  const events = step(state, []);
  assert.equal(hero.asleep, false);
  assert.equal(notes(events).some((t) => /falls asleep where he stands/.test(t)), false);
});

test("strain collapse: a thought he was about to act on is lost", () => {
  const { state, hero } = strained(STRAIN_COLLAPSE);
  hero.mind.pending = { act: { t: "sleep" }, due: state.step + 500, until: state.step + 900, waitIdle: false, dream: false } as never;
  step(state, []);
  assert.equal(hero.mind.pending, null);
});

test("strain collapse: sleep heals it, he wakes under 100, and it does not repeat at once", () => {
  const { state, hero } = strained(STRAIN_COLLAPSE);
  step(state, []);
  assert.equal(hero.asleep, true);
  let spikes = 0;
  for (let i = 0; i < COLLAPSE_STEPS + 50 && (hero.asleep || i < 5); i += 1) {
    spikes += notes(step(state, [])).filter((t) => /falls asleep where he stands/.test(t)).length;
  }
  assert.equal(hero.asleep, false, "he came round");
  assert.ok(hero.mind.strain < STRAIN_COLLAPSE, `strain ${hero.mind.strain}`);
  assert.equal(spikes, 0, "no second collapse while he slept");
});

test("strain collapse: the same seed collapses the same way", () => {
  const a = strained(STRAIN_COLLAPSE);
  const b = strained(STRAIN_COLLAPSE);
  for (let i = 0; i < 30; i += 1) { step(a.state, []); step(b.state, []); }
  assert.equal(hashState(a.state), hashState(b.state));
});
