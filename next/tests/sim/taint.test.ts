// Taint and the mutiny leap (plan.md 8a, P7b-4c): what the voice carries
// from host to host stays in bounds and only grows, a new host opens with
// a residue floor and leans toward the approach that made it, and a
// mutiny moves the voice for free: no shock, no adrift window.
import assert from "node:assert/strict";
import { test } from "node:test";
import { XP_LEAP } from "../../src/rules/adrift.ts";
import { assess } from "../../src/rules/discovery.ts";
import type { Profile } from "../../src/rules/discovery.ts";
import { STAGE_AT, stageOf } from "../../src/rules/mind.ts";
import { XP_AT, levelAt } from "../../src/rules/parasite.ts";
import {
  TAINT_LEAN, TAINT_RESIDUE_MAX, absorbTaint, taintLean, taintResidue,
} from "../../src/rules/taint.ts";
import { STEPS_PER_DAY } from "../../src/rules/time-scale.ts";
import { applyLeap } from "../../src/sim/adrift.ts";
import type { Command } from "../../src/sim/commands.ts";
import { startDiscovery } from "../../src/rules/discovery.ts";
import { tryExpel } from "../../src/sim/expel.ts";
import type { SimEvent } from "../../src/sim/events.ts";
import type { ActorState, SimState } from "../../src/sim/state.ts";
import { createState } from "../../src/sim/state.ts";
import { step } from "../../src/sim/step.ts";

function run(state: SimState, steps: number, commands: Command[] = []) {
  const events = [...step(state, commands)];
  for (let n = 1; n < steps; n++) events.push(...step(state, []));
  return events;
}
function party(seed = 7): { state: SimState; hero: ActorState; crew: ActorState[] } {
  const state = createState(seed);
  const hero = state.actors[0] as ActorState;
  run(state, 1, [
    { kind: "recruit", actor: hero.id, candidate: 0 },
    { kind: "recruit", actor: hero.id, candidate: 1 },
  ]);
  const crew = state.actors.slice(1);
  assert.equal(crew.length, 2);
  return { state, hero, crew };
}
const stats = { int: 3, intuition: 3, strength: 3, endurance: 3, dex: 3, will: 3 };
const profile: Profile = {
  stats, traits: [], mood: 60, strain: 0, hurt: false, starving: false, exhausted: false,
  alone: false, night: false, bond: 50, helped: 0, forgets: 0, hostile: false,
};

test("absorbing taint only grows it and stays in bounds", () => {
  const taint = { corruption: 30, resentment: 10 };
  absorbTaint(taint, { corruption: 10, resentment: 50 });
  assert.deepEqual(taint, { corruption: 30, resentment: 50 });
  absorbTaint(taint, { corruption: 500, resentment: -9 });
  assert.deepEqual(taint, { corruption: 100, resentment: 50 });
});

test("the residue floor grows with taint but never reaches Uneasy", () => {
  assert.equal(taintResidue({ corruption: 0, resentment: 0 }), 0);
  assert.ok(taintResidue({ corruption: 30, resentment: 0 }) < taintResidue({ corruption: 30, resentment: 30 }));
  const worst = taintResidue({ corruption: 100, resentment: 100 });
  assert.equal(worst, TAINT_RESIDUE_MAX);
  assert.equal(stageOf(worst), stageOf(0), "a tainted voice still opens on an unaware host");
  assert.ok(worst < (STAGE_AT[1] ?? 25));
});

test("taint leans Seduce on corruption and Scare on resentment, nothing else", () => {
  const taint = { corruption: 100, resentment: 50 };
  assert.equal(taintLean(undefined, "seduce"), 0);
  assert.ok(Math.abs(taintLean(taint, "seduce") - TAINT_LEAN) < 1e-9);
  assert.ok(Math.abs(taintLean(taint, "scare") - TAINT_LEAN / 2) < 1e-9);
  assert.equal(taintLean(taint, "soften"), 0);
  assert.equal(taintLean(taint, "forget"), 0);
  const plain = assess("seduce", profile).chance;
  assert.ok(assess("seduce", { ...profile, taint }).chance > plain);
  assert.equal(assess("soften", { ...profile, taint }).chance, assess("soften", profile).chance);
  const clean = { corruption: 0, resentment: 0 };
  assert.equal(assess("scare", { ...profile, taint: clean }).chance, assess("scare", profile).chance);
});

test("a mutiny is a free leap into the mutineer, and the taint goes along", () => {
  const { state, hero } = party(25);
  hero.needs.hunger = 95; hero.needs.thirst = 95; hero.needs.warmth = 95;
  state.conduct.score = 5;
  hero.mind.discovery = { ...startDiscovery(), corruption: 60, resentment: 20 };
  for (const c of state.actors.slice(1)) {
    c.x = hero.x; c.y = hero.y;
    c.rel.grievance = 80; c.rel.bond = 10; c.mood = 5;
    c.needs.hunger = 5; c.needs.thirst = 5; c.needs.warmth = 5;
  }
  state.parasite.xp = (XP_AT[2] ?? 0) + 10;
  state.parasite.level = levelAt(state.parasite.xp);
  const xpBefore = state.parasite.xp;
  state.step = STEPS_PER_DAY;
  step(state, []);
  assert.ok(state.crisis && state.crisis.kind === "mutiny", "warning starts");
  const mutineerId = state.crisis.actorId;
  state.crisis.untilStep = state.step;
  const events: SimEvent[] = step(state, []);
  assert.ok(events.some((e) => e.type === "tookOver"));
  const next = state.actors[0] as ActorState;
  assert.equal(next.id, mutineerId);
  assert.equal(state.parasite.adrift, null, "no adrift window");
  assert.equal(state.parasite.hosts, 2);
  assert.ok(state.parasite.xp >= xpBefore + XP_LEAP, "no shock, a small leap reward");
  assert.ok(state.parasite.taint.corruption >= 60, "his corruption stays with the voice");
  assert.ok(state.parasite.taint.resentment >= 20);
  assert.equal(next.mind.path, "none", "the new host starts fresh");
  assert.ok(next.mind.residue >= taintResidue(state.parasite.taint));
  assert.equal(hero.mind.discovery.corruption, 0, "the old host is clean of the voice");
  assert.equal(hero.mind.path, "none");
});

test("the voice that left a worn-down host enters the next one with a floor", () => {
  const { state, hero, crew } = party();
  hero.mind.discovery = { ...startDiscovery(), corruption: 70, resentment: 40 };
  hero.mind.path = "partner";
  hero.needs.hp = 0.001;
  hero.needs.thirst = 0;
  run(state, 200);
  assert.equal(hero.dead, true);
  assert.ok(state.parasite.adrift);
  assert.ok(state.parasite.taint.corruption >= 70, "death leaves the taint with the voice");
  const [heir] = crew as [ActorState, ActorState];
  heir.asleep = true;
  heir.rel.bond = 100;
  heir.x = hero.x + 1;
  heir.y = hero.y;
  heir.stats = { ...heir.stats, will: 1, intuition: 5 };
  const events: SimEvent[] = [];
  for (let tries = 0; tries < 20 && state.parasite.adrift; tries++) {
    state.parasite.adrift.sinceStep = state.step;
    assert.equal(applyLeap(state, heir.id, events), null);
  }
  assert.equal(state.parasite.adrift, null, "a sure host takes the voice");
  assert.equal(state.actors[0]?.id, heir.id);
  assert.ok(heir.mind.residue >= taintResidue(state.parasite.taint));
  assert.ok(heir.mind.residue > 0);
});

test("expulsion carries the taint into the next host as well", () => {
  const { state, hero, crew } = party();
  hero.mind.path = "hostile";
  hero.mind.discovery = { ...startDiscovery(), corruption: 50, resentment: 20 };
  for (const mate of crew) {
    mate.x = hero.x + 1;
    mate.y = hero.y;
    mate.rel.bond = 80;
  }
  hero.rel.bond = 90;
  let thrown = false;
  for (let tries = 0; tries < 400 && !thrown; tries++) thrown = tryExpel(state, hero, []);
  assert.ok(thrown);
  const next = state.actors[0] as ActorState;
  assert.notEqual(next.id, hero.id);
  assert.equal(state.parasite.taint.corruption, 50);
  assert.equal(state.parasite.taint.resentment, 20);
  assert.ok(next.mind.residue >= taintResidue(state.parasite.taint));
  assert.equal(hero.mind.discovery.corruption, 0);
});
