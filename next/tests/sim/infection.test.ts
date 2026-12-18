// The thread (plan.md 8b, P7c-2): contact builds exposure, the cap
// gates the roll, a seed incubates into a carrier, tells raise the
// host's suspicion, and a carrier is a lifeboat with no roll, no
// adrift window and a smaller shock.
import assert from "node:assert/strict";
import { test } from "node:test";
import { XP_LEAP, shockXp } from "../../src/rules/adrift.ts";
import {
  CARRIER_SHOCK_MULT, EXPOSURE_MAX, carrierCap, contactGain, incubationSteps, startInfection, xpUpkeep,
} from "../../src/rules/infection.ts";
import { XP_AT, levelAt } from "../../src/rules/parasite.ts";
import { STEPS_PER_OLD_TICK } from "../../src/rules/time-scale.ts";
import type { SimEvent } from "../../src/sim/events.ts";
import { hashState } from "../../src/sim/hash.ts";
import { infectedCount, updateInfection } from "../../src/sim/infection.ts";
import { earnXp } from "../../src/sim/parasite.ts";
import type { ActorState, SimState } from "../../src/sim/state.ts";
import { createState } from "../../src/sim/state.ts";
import { step } from "../../src/sim/step.ts";

// A hero with two companions standing next to him, fond of him.
function party(seed = 7): { state: SimState; hero: ActorState; crew: [ActorState, ActorState] } {
  const state = createState(seed);
  const hero = state.actors[0] as ActorState;
  step(state, [
    { kind: "recruit", actor: hero.id, candidate: 0 },
    { kind: "recruit", actor: hero.id, candidate: 1 },
  ]);
  const crew = state.actors.slice(1) as [ActorState, ActorState];
  assert.equal(crew.length, 2);
  for (const mate of crew) {
    mate.x = hero.x + 1;
    mate.y = hero.y;
    mate.rel.bond = 80;
  }
  return { state, hero, crew };
}
function setLevel(state: SimState, level: number): void {
  state.parasite.xp = XP_AT[level - 1] ?? 0;
  state.parasite.level = levelAt(state.parasite.xp);
  assert.equal(state.parasite.level, level);
}
// Jump to the top of game hour n and run the hourly beat.
function hour(state: SimState, n: number): SimEvent[] {
  state.step = n * STEPS_PER_OLD_TICK;
  const events: SimEvent[] = [];
  updateInfection(state, events);
  return events;
}
// An open, tired, low mood mark: the roll is as good as it gets.
function softMark(mate: ActorState): void {
  mate.stats.will = 1;
  mate.stats.intuition = 5;
  mate.stats.int = 5;
  mate.mood = 0;
  mate.needs.energy = 0;
}

test("contact builds exposure only when near and bonded", () => {
  const { state, hero, crew } = party();
  const [near, far] = crew;
  far.x = hero.x + 80;
  hour(state, 1);
  const gain = contactGain({ bond: 80, near: true, sharedFood: false, sharedCamp: false, sleepingNear: false });
  assert.ok(gain > 0);
  assert.equal(near.mind.infection.exposure, gain);
  assert.equal(far.mind.infection.exposure, 0, "out of earshot");
  near.mind.infection.exposure = 0;
  near.rel.bond = 5;
  hour(state, 2);
  assert.equal(near.mind.infection.exposure, 0, "a stranger's bond is too thin");
});

test("sleeping near the host soaks up exposure faster", () => {
  const { state, crew } = party();
  const [a, b] = crew;
  b.asleep = true;
  hour(state, 1);
  assert.ok(b.mind.infection.exposure > a.mind.infection.exposure);
});

test("no seed takes before the level gate, however full the exposure", () => {
  const { state, crew } = party();
  setLevel(state, 2);
  assert.equal(carrierCap(2), 0);
  for (let n = 1; n <= 40; n++) {
    for (const mate of crew) {
      softMark(mate);
      mate.mind.infection.exposure = EXPOSURE_MAX;
    }
    hour(state, n);
  }
  assert.equal(infectedCount(state), 0);
});

test("the cap holds: level 3 carries one thread, never two", () => {
  const { state, crew } = party();
  setLevel(state, 3);
  assert.equal(carrierCap(3), 1);
  for (let n = 1; n <= 300; n++) {
    for (const mate of crew) {
      softMark(mate);
      if (mate.mind.infection.stage === "none") mate.mind.infection.exposure = EXPOSURE_MAX;
    }
    hour(state, n);
  }
  assert.equal(infectedCount(state), 1, "a soft mark is seeded, and the second finds no room");
});

test("a seed incubates into a carrier after its hours, not before", () => {
  const { state, crew } = party();
  const [a] = crew;
  setLevel(state, 3);
  a.mind.infection = { stage: "seeded", sinceStep: STEPS_PER_OLD_TICK, exposure: 0 };
  const due = STEPS_PER_OLD_TICK + incubationSteps();
  hour(state, due / STEPS_PER_OLD_TICK - 1);
  assert.equal(a.mind.infection.stage, "seeded");
  const events = hour(state, due / STEPS_PER_OLD_TICK);
  assert.equal(a.mind.infection.stage, "carrier");
  assert.equal(a.mind.infection.sinceStep, due);
  assert.ok(events.some((e) => e.type === "note" && e.actor === a.id));
});

test("a dead companion's thread is gone and frees the slot", () => {
  const { state, crew } = party();
  const [a] = crew;
  a.mind.infection = { stage: "carrier", sinceStep: 0, exposure: 0 };
  assert.equal(infectedCount(state), 1);
  a.dead = true;
  assert.equal(infectedCount(state), 0, "the dead do not count");
  hour(state, 1);
  assert.deepEqual(a.mind.infection, startInfection());
});

test("a watcher with keen intuition may notice a carrier, and the host grows wary", () => {
  const { state, hero, crew } = party();
  const [a, b] = crew;
  a.mind.infection = { stage: "carrier", sinceStep: 0, exposure: 0 };
  b.stats.intuition = 5;
  const copy = JSON.parse(JSON.stringify(state)) as SimState;
  for (let n = 1; n <= 300; n++) {
    hour(state, n);
    hour(copy, n);
  }
  assert.ok(hero.mind.suspicion > 0, "someone noticed within 300 hours");
  assert.equal(hashState(copy), hashState(state), "the rolls replay from a reload");
});

test("with no thread in the party the hourly beat draws nothing", () => {
  const { state, crew } = party();
  setLevel(state, 1);
  const rng = state.rng;
  for (let n = 1; n <= 20; n++) hour(state, n);
  assert.equal(state.rng, rng, "no roll, no rng draw");
  assert.ok((crew[0] as ActorState).mind.infection.exposure > 0, "exposure still builds");
});

test("each carrier slows the voice's xp", () => {
  const plain = party();
  const held = party();
  held.crew[0].mind.infection = { stage: "carrier", sinceStep: 0, exposure: 0 };
  const before = plain.state.parasite.xp;
  earnXp(plain.state, 3, []);
  earnXp(held.state, 3, []);
  assert.equal(plain.state.parasite.xp - before, 3);
  assert.ok(Math.abs(held.state.parasite.xp - before - 3 * xpUpkeep(1)) < 1e-9);
  assert.ok(held.state.parasite.xp < plain.state.parasite.xp);
});

// A voice rich enough to feel a shock, then the host dies.
function dyingHost(plantCarrier: boolean): { state: SimState; xpBefore: number; crew: [ActorState, ActorState] } {
  const { state, hero, crew } = party();
  state.parasite.xp = (XP_AT[3] ?? 0) + 25;
  state.parasite.level = levelAt(state.parasite.xp);
  if (plantCarrier) {
    crew[1].rel.bond = 95;
    crew[1].mind.infection = { stage: "carrier", sinceStep: 0, exposure: 0 };
  }
  const xpBefore = state.parasite.xp;
  hero.needs.hp = 0.001;
  hero.needs.thirst = 0;
  for (let n = 0; n < 200; n++) step(state, []);
  assert.equal(hero.dead, true);
  return { state, xpBefore, crew };
}

test("a carrier is a lifeboat: no roll, no adrift, half the shock", () => {
  const { state, xpBefore, crew } = dyingHost(true);
  const [, chosen] = crew;
  assert.equal(state.parasite.adrift, null, "no window");
  assert.equal(state.actors[0]?.id, chosen.id, "the carrier with the best bond is the host");
  assert.equal(state.parasite.hosts, 2, "the hero was the first host");
  assert.deepEqual(chosen.mind.infection, startInfection(), "he is the host now, not a carrier");
  const lost = (xpBefore - shockXp(xpBefore, 4)) * CARRIER_SHOCK_MULT;
  assert.ok(Math.abs(state.parasite.xp - (xpBefore - lost + XP_LEAP)) < 1e-9, "half the shock, then the leap xp");
  const plain = dyingHost(false);
  assert.ok(state.parasite.xp > plain.state.parasite.xp, "a seeded-less death costs more");
});

test("a seed that has not matured is no lifeboat", () => {
  const { state, hero, crew } = party();
  crew[1].mind.infection = { stage: "seeded", sinceStep: 0, exposure: 0 };
  hero.needs.hp = 0.001;
  hero.needs.thirst = 0;
  for (let n = 0; n < 200; n++) step(state, []);
  assert.ok(state.parasite.adrift, "he is only seeded, so the voice drifts");
  assert.equal(state.actors[0]?.id, hero.id);
});
