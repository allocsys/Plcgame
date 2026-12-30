import assert from "node:assert/strict";
import { test } from "node:test";
import { cleanMind, startMind } from "../../src/rules/mind.ts";
import {
  BREAK_AFTER_STEPS, BREAK_SUSPICION, BREAK_VENT_TO,
  HARMONISE_AFTER_STEPS, strainRecoveryMult, suspicionDecayMult,
} from "../../src/rules/strain-break.ts";
import type { SimEvent } from "../../src/sim/events.ts";
import { hashState } from "../../src/sim/hash.ts";
import type { ActorState, SimState } from "../../src/sim/state.ts";
import { createState } from "../../src/sim/state.ts";
import { step } from "../../src/sim/step.ts";
import { updateStrainBreak } from "../../src/sim/strain-break.ts";

function host(strain: number): { state: SimState; hero: ActorState } {
  const state = createState(41);
  const hero = state.actors[0] as ActorState;
  hero.needs.hunger = 100;
  hero.needs.thirst = 100;
  hero.needs.warmth = 100;
  hero.needs.energy = 100;
  hero.mind.strain = strain;
  return { state, hero };
}
const notes = (events: SimEvent[]): string[] =>
  events.flatMap((e) => e.type === "note" ? [e.text] : []);

test("strain break: an hour at refusing strain breaks him, vents to pounding, suspicion up", () => {
  const { state, hero } = host(90);
  hero.mind.suspicion = 10;
  hero.mind.pending = { act: { t: "sleep" }, due: state.step + 5000, until: state.step + 9000, waitIdle: false, dream: false } as never;
  let broke: SimEvent[] = [];
  for (let i = 0; i < BREAK_AFTER_STEPS + 5 && broke.length === 0; i += 1) {
    broke = step(state, []).filter((e) => e.type === "strainBreak");
  }
  assert.equal(broke.length, 1, "he broke");
  assert.ok(hero.mind.strain <= BREAK_VENT_TO + 1, `strain vented to ${hero.mind.strain}`);
  assert.ok(hero.mind.suspicion >= 10 + BREAK_SUSPICION - 1, `suspicion ${hero.mind.suspicion}`);
  assert.equal(hero.order, null);
  assert.equal(hero.mind.pending, null, "the pending thought is lost");
  assert.equal(hero.mind.strainWatch.breaks, 1);
  assert.equal(hero.asleep, false, "a break is not a collapse");
});

test("strain break: the note explains it and tells the player to leave him be", () => {
  const { state, hero } = host(90);
  hero.mind.strainWatch.highSteps = BREAK_AFTER_STEPS - 1;
  const events: SimEvent[] = [];
  updateStrainBreak(state, hero, events);
  assert.ok(notes(events).some((t) => /breaks under the strain/.test(t) && /leave him be/.test(t)));
});

test("strain break: brief refusing strain that eases does not break him", () => {
  const { state, hero } = host(90);
  for (let i = 0; i < BREAK_AFTER_STEPS / 2; i += 1) updateStrainBreak(state, hero, []);
  hero.mind.strain = 50; // eased before the hour was up
  updateStrainBreak(state, hero, []);
  assert.equal(hero.mind.strainWatch.highSteps, 0, "the watch resets");
  assert.equal(hero.mind.strainWatch.breaks, 0);
});

test("strain break: cooldown stops a second break the same day", () => {
  const { state, hero } = host(90);
  hero.mind.strainWatch.highSteps = BREAK_AFTER_STEPS - 1;
  updateStrainBreak(state, hero, []);
  assert.equal(hero.mind.strainWatch.breaks, 1);
  hero.mind.strain = 95; // pushed straight back up
  hero.mind.strainWatch.highSteps = BREAK_AFTER_STEPS - 1;
  const events: SimEvent[] = [];
  updateStrainBreak(state, hero, events);
  assert.equal(hero.mind.strainWatch.breaks, 1, "no second break inside a day");
  assert.equal(events.some((e) => e.type === "strainBreak"), false);
});

test("strain break: he cannot break in his sleep", () => {
  const { state, hero } = host(95);
  hero.asleep = true;
  hero.mind.strainWatch.highSteps = BREAK_AFTER_STEPS - 1;
  updateStrainBreak(state, hero, []);
  assert.equal(hero.mind.strainWatch.breaks, 0);
  assert.equal(hero.mind.strainWatch.highSteps, 0);
});

test("harmonise: half a day under a headache settles head and voice", () => {
  const { state, hero } = host(10);
  let events: SimEvent[] = [];
  for (let i = 0; i < HARMONISE_AFTER_STEPS; i += 1) {
    events = [];
    updateStrainBreak(state, hero, events);
  }
  assert.equal(hero.mind.strainWatch.harmonised, true);
  assert.ok(events.some((e) => e.type === "harmonised"));
  assert.ok(notes(events).some((t) => /settle into step/.test(t)));
  assert.equal(strainRecoveryMult(hero.mind), 1.5);
  assert.equal(suspicionDecayMult(hero.mind), 2);
});

test("harmonise: pounding strain ends it, with a note", () => {
  const { state, hero } = host(10);
  hero.mind.strainWatch.harmonised = true;
  hero.mind.strain = 65;
  const events: SimEvent[] = [];
  updateStrainBreak(state, hero, events);
  assert.equal(hero.mind.strainWatch.harmonised, false);
  assert.ok(notes(events).some((t) => /quiet in his head is gone/.test(t)));
  assert.equal(strainRecoveryMult(hero.mind), 1);
});

test("harmonise: strain heals faster while harmonised, through the real step", () => {
  const calm = host(20);
  const plain = host(20);
  calm.hero.mind.strainWatch.harmonised = true;
  for (let i = 0; i < 750; i += 1) { step(calm.state, []); step(plain.state, []); }
  assert.ok(
    calm.hero.mind.strain < plain.hero.mind.strain,
    `harmonised ${calm.hero.mind.strain} vs plain ${plain.hero.mind.strain}`,
  );
});

test("strain break: old saves without the watch load unbroken; junk drops", () => {
  const old = JSON.parse(JSON.stringify(startMind())) as Record<string, unknown>;
  delete old.strainWatch;
  assert.deepEqual(cleanMind(old).strainWatch, startMind().strainWatch);
  const junk = { ...old, strainWatch: { highSteps: -5, calmSteps: "x", lastBreakStep: "soon", harmonised: "yes", breaks: 2.9 } };
  const cleaned = cleanMind(junk).strainWatch;
  assert.equal(cleaned.highSteps, 0);
  assert.equal(cleaned.calmSteps, 0);
  assert.equal(cleaned.lastBreakStep, null);
  assert.equal(cleaned.harmonised, false);
  assert.equal(cleaned.breaks, 2);
  const round = cleanMind(JSON.parse(JSON.stringify(startMind())));
  assert.deepEqual(round.strainWatch, startMind().strainWatch);
});

test("strain break: the same seed breaks the same way", () => {
  const a = host(90);
  const b = host(90);
  for (let i = 0; i < BREAK_AFTER_STEPS + 30; i += 1) { step(a.state, []); step(b.state, []); }
  assert.equal(a.hero.mind.strainWatch.breaks, 1);
  assert.equal(hashState(a.state), hashState(b.state));
});
