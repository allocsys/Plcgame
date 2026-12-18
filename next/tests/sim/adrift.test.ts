// The voice without a host (plan.md 8a, "Host death", P7b-3a): the
// shock never drops a level, the window ends the tale, leaps are
// seeded and reachable only in range, and adrift survives a save.
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  ADRIFT_WINDOW_STEPS, HAND_OVER_BONUS, LEAP_FAIL_COST_STEPS, LEAP_MAX, LEAP_MIN, adriftLeft,
  leapChance, oddsTag, shockXp,
} from "../../src/rules/adrift.ts";
import type { LeapInput } from "../../src/rules/adrift.ts";
import { LEVEL_CAP, XP_AT, cleanParasite, levelAt, perksAt } from "../../src/rules/parasite.ts";
import { adriftStepsLeft, isHandOver, leapCandidates } from "../../src/sim/adrift.ts";
import type { Command } from "../../src/sim/commands.ts";
import { hashState } from "../../src/sim/hash.ts";
import type { ActorState, SimState } from "../../src/sim/state.ts";
import { createState } from "../../src/sim/state.ts";
import { step } from "../../src/sim/step.ts";

function run(state: SimState, steps: number, commands: Command[] = []) {
  const events = [...step(state, commands)];
  for (let n = 1; n < steps; n++) events.push(...step(state, []));
  return events;
}
// A hero with two companions, the hero dies, and the voice drifts.
function adriftParty(seed = 7): { state: SimState; hero: ActorState; crew: ActorState[] } {
  const state = createState(seed);
  const hero = state.actors[0] as ActorState;
  run(state, 1, [
    { kind: "recruit", actor: hero.id, candidate: 0 },
    { kind: "recruit", actor: hero.id, candidate: 1 },
  ]);
  const crew = state.actors.slice(1);
  assert.equal(crew.length, 2);
  hero.needs.hp = 0.001;
  hero.needs.thirst = 0;
  run(state, 200);
  assert.equal(hero.dead, true);
  assert.ok(state.parasite.adrift, "the voice is adrift");
  return { state, hero, crew };
}
const base: LeapInput = {
  level: 1, distance: 3, bond: 50,
  stats: { int: 3, intuition: 3, strength: 3, endurance: 3, dex: 3, will: 3 },
  asleep: false, injured: false, exhausted: false, mood: 60, strain: 0,
};

test("shock costs xp but never a level", () => {
  for (let level = 1; level <= LEVEL_CAP; level++) {
    const floor = XP_AT[level - 1] ?? 0;
    const xp = shockXp(floor, level);
    assert.equal(xp, floor, `level ${level} at its floor stays put`);
    const rich = floor + 20;
    const after = shockXp(rich, level);
    assert.ok(after >= floor && after <= rich);
    assert.equal(levelAt(after), levelAt(floor));
  }
  assert.ok(shockXp(1000, 8) < 1000, "a rich voice does lose some");
});

test("leap odds stay in bounds, reward weak hosts, and fall to 0 out of reach", () => {
  const range = perksAt(1).leapRange;
  assert.equal(leapChance({ ...base, distance: range + 0.5 }), 0);
  const plain = leapChance(base);
  assert.ok(plain >= LEAP_MIN && plain <= LEAP_MAX);
  assert.ok(leapChance({ ...base, asleep: true }) > plain);
  assert.ok(leapChance({ ...base, bond: 100 }) > plain);
  assert.ok(leapChance({ ...base, strain: 100 }) < plain);
  assert.ok(leapChance({ ...base, distance: 1 }) > leapChance({ ...base, distance: range }));
  assert.ok(leapChance({ ...base, level: 10 }) > plain, "a higher level leaps better");
  const sure = leapChance({
    ...base, bond: 100, asleep: true, injured: true, exhausted: true, mood: 10,
    stats: { ...base.stats, intuition: 5, will: 1 },
  });
  assert.equal(sure, LEAP_MAX);
  assert.equal(oddsTag(0.1), "long shot");
  assert.equal(oddsTag(0.3), "fair");
  assert.equal(oddsTag(0.6), "good");
  assert.equal(oddsTag(0.9), "sure");
});

test("the window counts down to zero", () => {
  assert.equal(adriftLeft(100, 100), ADRIFT_WINDOW_STEPS);
  assert.equal(adriftLeft(100, 100 + ADRIFT_WINDOW_STEPS), 0);
  assert.equal(adriftLeft(100, 100 + ADRIFT_WINDOW_STEPS * 2), 0);
});

test("host death sets the voice adrift once, with the shock applied once", () => {
  const state = createState(7);
  const hero = state.actors[0] as ActorState;
  run(state, 1, [{ kind: "recruit", actor: hero.id, candidate: 0 }]);
  state.parasite.xp = (XP_AT[3] ?? 0) + 25;
  state.parasite.level = levelAt(state.parasite.xp);
  const before = { xp: state.parasite.xp, level: state.parasite.level };
  assert.equal(before.level, 4);
  hero.needs.hp = 0.001;
  hero.needs.thirst = 0;
  run(state, 200);
  const adrift = state.parasite.adrift;
  assert.ok(adrift);
  assert.ok(state.parasite.xp < before.xp, "the shock took some xp");
  assert.equal(state.parasite.level, before.level, "and no level");
  const afterShock = state.parasite.xp;
  run(state, 50);
  assert.equal(state.parasite.xp, afterShock, "the shock is not repeated");
  assert.equal(state.parasite.adrift?.sinceStep, adrift.sinceStep);
  assert.ok((adriftStepsLeft(state) ?? 0) < ADRIFT_WINDOW_STEPS);
});

test("an empty party is the ordinary ending, not adrift", () => {
  const state = createState(7);
  const hero = state.actors[0] as ActorState;
  hero.needs.hp = 0.001;
  hero.needs.thirst = 0;
  run(state, 200);
  assert.equal(state.parasite.adrift, null);
  assert.equal(state.escape.over, true);
  assert.equal(state.escape.ending?.cause !== "the voice faded", true);
});

test("when the window runs out the voice fades and the tale ends", () => {
  const { state } = adriftParty();
  assert.equal(state.escape.over, false);
  const adrift = state.parasite.adrift;
  assert.ok(adrift);
  adrift.sinceStep = state.step - ADRIFT_WINDOW_STEPS;
  const events = step(state, []);
  assert.ok(events.some((e) => e.type === "gameOver"));
  assert.equal(state.escape.over, true);
  assert.equal(state.escape.ending?.via, "death");
  assert.equal(state.escape.ending?.cause, "the voice faded");
});

test("leap candidates need reach, and carry an odds tag", () => {
  const { state, crew } = adriftParty();
  const [a, b] = crew as [ActorState, ActorState];
  let list = leapCandidates(state);
  for (const c of list) assert.equal(c.tag, oddsTag(c.chance));
  const far = state.actors[0] as ActorState;
  a.x = far.x + 1;
  a.y = far.y;
  b.x = far.x + 80;
  b.y = far.y;
  list = leapCandidates(state);
  assert.deepEqual(list.map((c) => c.actor.id), [a.id]);
  state.parasite.level = LEVEL_CAP;
  b.x = far.x + perksAt(LEVEL_CAP).leapRange - 1;
  assert.ok(leapCandidates(state).some((c) => c.actor.id === b.id), "a high level reaches further");
});

test("a leap out of reach is rejected, and costs nothing", () => {
  const { state, crew } = adriftParty();
  const [a] = crew as [ActorState];
  const hero = state.actors[0] as ActorState;
  a.x = hero.x + 80;
  a.y = hero.y;
  const since = state.parasite.adrift?.sinceStep;
  const events = step(state, [{ kind: "leap", target: a.id }]);
  assert.ok(events.some((e) => e.type === "commandRejected"));
  assert.equal(state.parasite.adrift?.sinceStep, since);
  assert.equal(state.actors[0]?.id, hero.id);
});

test("a missed leap burns an hour; a landed one clears adrift and counts a host", () => {
  const { state, crew } = adriftParty();
  const [a] = crew as [ActorState];
  const hero = state.actors[0] as ActorState;
  // A hard mark: a miss is likely, but any outcome is checked.
  a.x = hero.x + 1;
  a.y = hero.y;
  a.rel.bond = 0;
  a.stats.intuition = 1;
  a.stats.will = 5;
  a.mind.strain = 100;
  const hostsBefore = state.parasite.hosts;
  let misses = 0;
  let landed = false;
  for (let tries = 0; tries < 60 && !landed && state.parasite.adrift; tries++) {
    const before = state.parasite.adrift.sinceStep;
    const events = step(state, [{ kind: "leap", target: a.id }]);
    if (events.some((e) => e.type === "tookOver")) {
      landed = true;
    } else {
      misses++;
      const left = state.parasite.adrift?.sinceStep ?? 0;
      assert.equal(left, Math.max(0, before - LEAP_FAIL_COST_STEPS), "a miss shrinks the window");
    }
  }
  assert.ok(misses >= 1, "a long shot misses at least once");
  if (landed) {
    assert.equal(state.parasite.adrift, null);
    assert.equal(state.parasite.hosts, hostsBefore + 1);
    assert.equal(state.actors[0]?.id, a.id);
  }
});

test("leaps replay deterministically from a reload", () => {
  const { state, crew } = adriftParty();
  const [a] = crew as [ActorState];
  const copy = JSON.parse(JSON.stringify(state)) as SimState;
  for (let n = 0; n < 6; n++) {
    step(state, [{ kind: "leap", target: a.id }]);
    step(copy, [{ kind: "leap", target: a.id }]);
  }
  assert.equal(hashState(copy), hashState(state));
  assert.deepEqual(copy, state);
});

test("adrift survives the save backfill and shows in the hash", () => {
  const { state } = adriftParty();
  const saved = cleanParasite(JSON.parse(JSON.stringify(state.parasite)));
  assert.deepEqual(saved, state.parasite);
  const adrift = state.parasite.adrift;
  assert.ok(adrift);
  const before = hashState(state);
  state.parasite.adrift = null;
  assert.notEqual(hashState(state), before);
  state.parasite.adrift = adrift;
  assert.equal(hashState(state), before);
});

// A rich voice, a party of one, and a host who dies with this path.
function dyingHost(path: "ally" | "none"): { state: SimState; xpBefore: number } {
  const state = createState(7);
  const hero = state.actors[0] as ActorState;
  run(state, 1, [{ kind: "recruit", actor: hero.id, candidate: 0 }]);
  state.parasite.xp = (XP_AT[3] ?? 0) + 25;
  state.parasite.level = levelAt(state.parasite.xp);
  hero.mind.path = path;
  hero.needs.hp = 0.001;
  hero.needs.thirst = 0;
  const xpBefore = state.parasite.xp;
  run(state, 200);
  assert.ok(state.parasite.adrift, "the voice is adrift");
  return { state, xpBefore };
}

test("a willing hand-over (an Ally host) spares the shock", () => {
  const ally = dyingHost("ally");
  assert.equal(ally.state.parasite.xp, ally.xpBefore, "no xp lost");
  const other = dyingHost("none");
  assert.ok(other.state.parasite.xp < other.xpBefore, "an unwilling host costs the shock");
  assert.equal(isHandOver(ally.state.actors[0] as ActorState), true);
  assert.equal(isHandOver(other.state.actors[0] as ActorState), false);
});

test("a hand-over eases the leap, and the bonus is only for Allies", () => {
  const plain = leapChance(base);
  const eased = leapChance({ ...base, handOver: true });
  assert.ok(Math.abs(eased - plain - HAND_OVER_BONUS) < 1e-9);
  const ally = dyingHost("ally");
  const other = dyingHost("none");
  const a = leapCandidates(ally.state)[0];
  const b = leapCandidates(other.state)[0];
  assert.ok(a && b, "both have a companion in reach");
  assert.ok(a.chance > b.chance, "the Ally's companion is easier to take");
});
