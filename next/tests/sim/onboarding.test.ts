// First-day pacing and the tutorial nudge (P8-1): a guided fresh game
// eases suspicion and strain through its first day, hints at nudging
// until a thought lands, and the first thought always lands, free.
// Unguided runs (saves, scenarios, tests) are untouched.
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  GRACE_FLOOR, GRACE_STEPS, HINT_STEPS, HINT_TEXT, LESSON_DONE, lessonPending, paceFactor,
} from "../../src/rules/onboarding.ts";
import { cleanParasite, startParasite } from "../../src/rules/parasite.ts";
import type { SimEvent } from "../../src/sim/events.ts";
import { hashState } from "../../src/sim/hash.ts";
import { startGuided, updateLesson } from "../../src/sim/onboarding.ts";
import { gainSuspicion } from "../../src/sim/parasite.ts";
import { parseSave, serializeSave } from "../../src/sim/save.ts";
import type { ActorState, SimState } from "../../src/sim/state.ts";
import { createState } from "../../src/sim/state.ts";
import { step } from "../../src/sim/step.ts";

function fresh(seed: number, guided: boolean): { state: SimState; hero: ActorState } {
  const state = createState(seed);
  if (guided) startGuided(state);
  const hero = state.actors[0] as ActorState;
  hero.needs.hunger = 100;
  hero.needs.thirst = 100;
  hero.needs.warmth = 100;
  hero.needs.energy = 100;
  return { state, hero };
}
const notes = (events: SimEvent[]): string[] =>
  events.flatMap((e) => (e.type === "note" ? [e.text] : []));
const goNudge = (hero: ActorState) =>
  ({ kind: "nudge", actor: hero.id, nudge: "go", x: hero.x + 3, y: hero.y }) as const;

test("rules: pace eases from the floor to full across the first day, never for unguided", () => {
  assert.equal(paceFactor(false, 0), 1);
  assert.equal(paceFactor(true, 0), GRACE_FLOOR);
  assert.equal(paceFactor(true, GRACE_STEPS), 1);
  assert.equal(paceFactor(true, GRACE_STEPS * 5), 1);
  let last = paceFactor(true, 0);
  for (let s = 1; s <= 10; s++) {
    const now = paceFactor(true, (GRACE_STEPS * s) / 10);
    assert.ok(now >= last, "the ease only rises");
    last = now;
  }
  assert.equal(paceFactor(true, Number.NaN), 1);
  assert.equal(paceFactor(true, -50), GRACE_FLOOR);
});

test("rules: the lesson waits for a guided run that has not been taught", () => {
  assert.equal(lessonPending(true, false), true);
  assert.equal(lessonPending(true, true), false);
  assert.equal(lessonPending(false, false), false);
  assert.equal(HINT_STEPS.length, HINT_TEXT.length);
  assert.ok(HINT_STEPS.every((s, i) => i === 0 || s > (HINT_STEPS[i - 1] as number)));
});

test("save: guided and taught default off, survive a round trip, junk drops", () => {
  const start = startParasite();
  assert.equal(start.guided, false);
  assert.equal(start.taught, false);
  assert.equal(cleanParasite({ guided: "yes", taught: 1 }).guided, false);
  assert.equal(cleanParasite({ guided: "yes", taught: 1 }).taught, false);
  assert.equal(cleanParasite({ guided: true, taught: true }).guided, true);
  const { state } = fresh(5, true);
  const loaded = parseSave(serializeSave(state));
  assert.ok(loaded.ok);
  if (loaded.ok) {
    assert.equal(loaded.state.parasite.guided, true);
    assert.equal(loaded.state.parasite.taught, false);
    assert.equal(hashState(loaded.state), hashState(state));
  }
});

test("a guided run builds suspicion at half rate at the start, in full after the first day", () => {
  const plain = fresh(7, false);
  const guided = fresh(7, true);
  gainSuspicion(plain.state, plain.hero.mind, 10);
  gainSuspicion(guided.state, guided.hero.mind, 10);
  assert.ok(plain.hero.mind.suspicion > 0);
  assert.ok(Math.abs(guided.hero.mind.suspicion - plain.hero.mind.suspicion * GRACE_FLOOR) < 1e-9);
  const later = fresh(7, true);
  later.state.step = GRACE_STEPS;
  gainSuspicion(later.state, later.hero.mind, 10);
  assert.ok(Math.abs(later.hero.mind.suspicion - plain.hero.mind.suspicion) < 1e-9);
});

test("hints: only a guided, untaught run is reminded, on the fixed steps", () => {
  const { state, hero } = fresh(3, true);
  for (let i = 0; i < HINT_STEPS.length; i++) {
    state.step = HINT_STEPS[i] as number;
    const events: SimEvent[] = [];
    updateLesson(state, events);
    assert.deepEqual(events, [{ type: "note", actor: hero.id, text: HINT_TEXT[i] }]);
  }
  state.step = (HINT_STEPS[0] as number) + 1;
  const quiet: SimEvent[] = [];
  updateLesson(state, quiet);
  assert.deepEqual(quiet, [], "no hint between the hint steps");
  state.step = HINT_STEPS[0] as number;
  state.parasite.taught = true;
  const taught: SimEvent[] = [];
  updateLesson(state, taught);
  assert.deepEqual(taught, [], "a taught player is left alone");
  const plain = fresh(3, false);
  plain.state.step = HINT_STEPS[0] as number;
  const unguided: SimEvent[] = [];
  updateLesson(plain.state, unguided);
  assert.deepEqual(unguided, [], "an unguided run gets no hints");
});

test("the first thought a guided player plants always lands, free, and ends the lesson", () => {
  for (const seed of [1, 2, 3, 4, 5, 6, 7, 8]) {
    const { state, hero } = fresh(seed, true);
    const events = step(state, [goNudge(hero)]);
    assert.equal(state.parasite.taught, true, `seed ${seed}: the lesson is over`);
    assert.ok(hero.mind.pending !== null || hero.action !== null || hero.order !== null,
      `seed ${seed}: he took the thought`);
    assert.equal(hero.mind.strain, 0, `seed ${seed}: no strain`);
    assert.equal(hero.mind.suspicion, 0, `seed ${seed}: no suspicion`);
    assert.ok(notes(events).includes(LESSON_DONE), `seed ${seed}: told what it cost`);
  }
});

test("after the lesson the next thought is weighed like any other", () => {
  const { state, hero } = fresh(11, true);
  step(state, [goNudge(hero)]);
  hero.mind.pending = null;
  hero.mind.recent = [];
  step(state, [{ kind: "nudge", actor: hero.id, nudge: "go", x: hero.x - 4, y: hero.y + 2 }]);
  assert.equal(state.parasite.taught, true);
  assert.ok(hero.mind.strain > 0 || hero.mind.suspicion > 0,
    "a second thought is not free");
});

test("an unguided run never runs the lesson", () => {
  const { state, hero } = fresh(1, false);
  const events = step(state, [goNudge(hero)]);
  assert.equal(state.parasite.taught, false);
  assert.ok(!notes(events).includes(LESSON_DONE));
});
