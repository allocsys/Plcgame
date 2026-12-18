// P7: the Discovery branch in the sim: it opens at Aware, closes if
// nobody answers, resolves each approach from state.rng, and changes
// how he treats later thoughts.
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  APPROACH_PATH, DISCOVERY_WAIT_STEPS, FORGET_RESIDUE, HOSTILE_RETRY_STEPS, HOSTILE_SUSPICION,
  HOUR_STEPS, OPEN_LINE, SILENCE_LINE, SILENCE_SUSPICION,
} from "../../src/rules/discovery.ts";
import type { Approach } from "../../src/rules/discovery.ts";
import { CLASH_FIT } from "../../src/rules/mind.ts";
import type { SimEvent } from "../../src/sim/events.ts";
import { assessAll } from "../../src/sim/discovery.ts";
import { inspireFit, overridden } from "../../src/sim/inspire-fit.ts";
import { updateMind } from "../../src/sim/mind.ts";
import type { SimState } from "../../src/sim/state.ts";
import { createState } from "../../src/sim/state.ts";
import { step } from "../../src/sim/step.ts";

function hero(state: SimState) {
  const actor = state.actors[0];
  assert.ok(actor);
  return actor;
}

// A keen host who has reached Aware.
function aware(seed = 3): SimState {
  const state = createState(seed);
  const who = hero(state);
  who.stats.intuition = 5;
  who.stats.int = 5;
  who.mind.suspicion = 85;
  return state;
}

// He has stopped and waits for an answer.
function waiting(seed = 3): SimState {
  const state = aware(seed);
  hero(state).mind.discovery.open = state.step;
  return state;
}

const notes = (events: SimEvent[]): string[] =>
  events.flatMap((e) => (e.type === "note" ? [e.text] : []));

// The first hour (up to `hours`) in which updateMind opens the branch, or 0.
function firstOpening(state: SimState, from: number, hours: number): number {
  const who = hero(state);
  for (let hour = from; hour <= hours; hour++) {
    state.step = hour * HOUR_STEPS;
    updateMind(state, []);
    if (who.mind.discovery.open !== null) return hour;
  }
  return 0;
}

test("at Aware he notices the voice within a few hours and says so", () => {
  const state = aware();
  const who = hero(state);
  who.mind.pending = { kind: "go", act: { t: "go", x: 1, y: 1 }, due: 99999, waitIdle: false, until: 99999 };
  const events: SimEvent[] = [];
  let hour = 0;
  for (let h = 1; h <= 40 && !hour; h++) {
    state.step = h * HOUR_STEPS;
    updateMind(state, events);
    if (who.mind.discovery.open !== null) hour = h;
  }
  assert.ok(hour > 0, "never opened");
  assert.equal(who.mind.discovery.open, hour * HOUR_STEPS);
  assert.equal(who.mind.pending, null);
  assert.ok(notes(events).includes(OPEN_LINE));
});

test("below Aware, asleep, or once he knows, the branch stays shut", () => {
  const calm = aware();
  hero(calm).mind.suspicion = 70;
  assert.equal(firstOpening(calm, 1, 60), 0);
  const asleep = aware();
  hero(asleep).asleep = true;
  assert.equal(firstOpening(asleep, 1, 60), 0);
  for (const path of ["partner", "cowed", "ally"] as const) {
    const known = aware();
    hero(known).mind.path = path;
    assert.equal(firstOpening(known, 1, 60), 0);
  }
});

test("a Hostile host is approached again only after a day", () => {
  const state = aware();
  const who = hero(state);
  who.mind.path = "hostile";
  who.mind.suspicion = HOSTILE_SUSPICION;
  who.mind.discovery.lastFail = 0;
  const dayHours = HOSTILE_RETRY_STEPS / HOUR_STEPS;
  assert.equal(firstOpening(state, 1, dayHours - 1), 0);
  assert.ok(firstOpening(state, dayHours, dayHours + 60) > 0);
});

test("no answer in time and he shrugs it off", () => {
  const state = waiting();
  const who = hero(state);
  state.step = DISCOVERY_WAIT_STEPS - 1;
  updateMind(state, []);
  assert.equal(who.mind.discovery.open, 0);
  state.step = DISCOVERY_WAIT_STEPS;
  const events: SimEvent[] = [];
  updateMind(state, events);
  assert.equal(who.mind.discovery.open, null);
  assert.ok(who.mind.suspicion <= SILENCE_SUSPICION);
  assert.equal(who.mind.path, "none");
  assert.ok(notes(events).includes(SILENCE_LINE));
});

test("silence leaves a Hostile host's suspicion alone and starts the retry clock", () => {
  const state = waiting();
  const who = hero(state);
  who.mind.path = "hostile";
  who.mind.suspicion = HOSTILE_SUSPICION;
  state.step = DISCOVERY_WAIT_STEPS;
  updateMind(state, []);
  assert.equal(who.mind.discovery.open, null);
  assert.ok(who.mind.suspicion > SILENCE_SUSPICION);
  assert.equal(who.mind.discovery.lastFail, DISCOVERY_WAIT_STEPS);
});

test("an answer with nothing to answer is rejected", () => {
  const state = aware();
  const events = step(state, [{ kind: "discover", actor: hero(state).id, approach: "forget" }]);
  assert.ok(events.some((e) => e.type === "commandRejected" && e.commandKind === "discover"));
});

test("a greyed approach is refused and he keeps waiting", () => {
  const state = waiting();
  const who = hero(state);
  assert.equal(who.mind.discovery.helped, 0);
  const events = step(state, [{ kind: "discover", actor: who.id, approach: "soften" }]);
  assert.ok(events.some((e) => e.type === "commandRejected"));
  assert.equal(who.mind.discovery.open, 0);
  assert.equal(who.mind.path, "none");
});

test("thoughts wait while he is speaking to the voice", () => {
  const state = waiting();
  const who = hero(state);
  const events = step(state, [{ kind: "nudge", actor: who.id, nudge: "go", x: who.x + 2, y: who.y }]);
  assert.ok(events.some((e) => e.type === "commandRejected" && e.commandKind === "nudge"));
  assert.equal(who.mind.pending, null);
});

// Try one approach on many seeds and sort the outcomes.
function outcomes(approach: Approach): { wins: SimState[]; losses: SimState[] } {
  const wins: SimState[] = [];
  const losses: SimState[] = [];
  for (let seed = 1; seed <= 120; seed++) {
    const state = waiting();
    hero(state).mind.discovery.helped = 6; // enough trust for Soften
    hero(state).mind.discovery.forgets = 0;
    state.rng = seed;
    step(state, [{ kind: "discover", actor: hero(state).id, approach }]);
    (hero(state).mind.path === "hostile" ? losses : wins).push(state);
  }
  return { wins, losses };
}

for (const approach of ["seduce", "scare", "soften"] as const) {
  test(`${approach}: sometimes works, sometimes ends Hostile`, () => {
    const { wins, losses } = outcomes(approach);
    assert.ok(wins.length > 10 && losses.length > 10, `${wins.length} wins, ${losses.length} losses`);
    for (const state of wins) {
      const who = hero(state);
      assert.equal(who.mind.path, APPROACH_PATH[approach]);
      assert.equal(who.mind.discovery.open, null);
    }
    for (const state of losses) {
      const who = hero(state);
      assert.ok(who.mind.suspicion >= HOSTILE_SUSPICION - 1);
      assert.equal(who.mind.discovery.open, null);
      assert.equal(who.mind.discovery.lastFail, 0);
    }
  });
}

test("forget: back to Unaware at the residue floor, and weaker next time", () => {
  const { wins, losses } = outcomes("forget");
  assert.ok(wins.length > 10 && losses.length > 10, `${wins.length} wins, ${losses.length} losses`);
  for (const state of wins) {
    const who = hero(state);
    assert.equal(who.mind.path, "none");
    assert.equal(who.mind.discovery.forgets, 1);
    assert.ok(who.mind.residue >= FORGET_RESIDUE - 1e-9);
    assert.ok(who.mind.suspicion <= who.mind.residue + 1e-9);
    assert.equal(who.mind.recent.length, 0);
    const before = assessAll(createState(3), hero(createState(3))).find((a) => a.approach === "forget");
    const after = assessAll(state, who).find((a) => a.approach === "forget");
    assert.ok(before && after && after.chance < before.chance + 1e-9);
  }
});

test("outcomes are deterministic from the seed", () => {
  const run = (): string => {
    const state = waiting();
    state.rng = 77;
    step(state, [{ kind: "discover", actor: hero(state).id, approach: "scare" }]);
    return JSON.stringify(hero(state).mind);
  };
  assert.equal(run(), run());
});

test("a Hostile host's suspicion does not fade, an ordinary one's does", () => {
  const keep = aware();
  hero(keep).mind.path = "hostile";
  hero(keep).mind.suspicion = 90;
  const fade = aware();
  hero(fade).mind.suspicion = 90;
  for (let i = 0; i < 300; i++) {
    keep.step = 1 + i;
    fade.step = 1 + i; // off the hour: no new discovery rolls
    updateMind(keep, []);
    updateMind(fade, []);
  }
  assert.equal(hero(keep).mind.suspicion, 90);
  assert.ok(hero(fade).mind.suspicion < 90);
});

// A fresh state whose "go here" thought clashes without being overridden.
function clashing(): SimState {
  for (let hunger = 30; hunger >= 11; hunger--) {
    const state = createState(3);
    const who = hero(state);
    who.needs.hunger = hunger;
    who.needs.thirst = hunger;
    const act = { t: "go", x: who.x, y: who.y } as const;
    if (!overridden(state, who, act) && inspireFit(state, who, act) < CLASH_FIT) return state;
  }
  throw new Error("no clashing setup found");
}

test("an Ally turns down a clashing thought for good, at no cost", () => {
  for (let seed = 1; seed <= 20; seed++) {
    const state = clashing();
    const who = hero(state);
    who.mind.path = "ally";
    state.rng = seed;
    step(state, [{ kind: "nudge", actor: who.id, nudge: "go", x: who.x, y: who.y }]);
    assert.equal(who.mind.pending, null);
    assert.equal(who.mind.strain, 0);
    assert.equal(who.mind.recent.length, 0);
    assert.equal(who.mind.suspicion, 0);
  }
});
