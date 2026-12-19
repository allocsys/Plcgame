// The hive link (P7f-2, plan.md 8c): linked carriers share strain, a
// carrier pushed too hard leaks suspicion into every host, and the same
// thought given to several hosts together lands easier with the strain
// split, for a little focus.
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  HIVE_SHARE, POOL_ACCEPT, POOL_FOCUS, POOL_MAX_HOSTS, POOL_WINDOW_STEPS, STRESS_LEAK, STRESS_STRAIN,
  evenStrain, poolAccept, poolExtra, poolSplit, stressed,
} from "../../src/rules/hive.ts";
import { STEPS_PER_OLD_TICK } from "../../src/rules/time-scale.ts";
import { linkedCarriers, pooledWith, updateHive } from "../../src/sim/hive.ts";
import type { ActorState, SimState } from "../../src/sim/state.ts";
import { createState } from "../../src/sim/state.ts";
import { step } from "../../src/sim/step.ts";

function party(seed: number): { state: SimState; host: ActorState; crew: [ActorState, ActorState] } {
  const state = createState(seed);
  const host = state.actors[0] as ActorState;
  step(state, [
    { kind: "recruit", actor: host.id, candidate: 0 },
    { kind: "recruit", actor: host.id, candidate: 1 },
  ]);
  const crew = state.actors.slice(1) as [ActorState, ActorState];
  assert.equal(crew.length, 2);
  for (const who of [host, ...crew]) {
    who.needs.hunger = 100;
    who.needs.thirst = 100;
    who.needs.warmth = 100;
    who.needs.energy = 100;
  }
  return { state, host, crew };
}
const makeCarrier = (mate: ActorState): void => {
  mate.mind.infection.stage = "carrier";
  mate.mind.infection.sinceStep = 0;
};
const hour = (n: number): number => n * STEPS_PER_OLD_TICK;

test("rules: strain evens part of the way to the mean and the total stays", () => {
  const out = evenStrain([80, 20]);
  assert.equal(out[0], 80 + HIVE_SHARE * (50 - 80));
  assert.equal(out[1], 20 + HIVE_SHARE * (50 - 20));
  assert.ok(Math.abs(out.reduce((a, b) => a + b, 0) - 100) < 1e-9);
  assert.deepEqual(evenStrain([40, 40, 40]), [40, 40, 40]);
  assert.deepEqual(evenStrain([55]), [55], "one carrier is not a link");
  assert.deepEqual(evenStrain([]), []);
  assert.deepEqual(evenStrain([Number.NaN, 60], 0.5), [15, 45], "junk reads as no strain");
});

test("rules: the pool counts extra hosts to three, adds 10% each and splits the strain", () => {
  assert.equal(poolExtra(0), 0);
  assert.equal(poolExtra(1), 1);
  assert.equal(poolExtra(7), POOL_MAX_HOSTS - 1, "three hosts at most");
  assert.equal(poolExtra(Number.NaN), 0);
  assert.equal(poolExtra(-2), 0);
  assert.equal(poolAccept(1), POOL_ACCEPT);
  assert.equal(poolAccept(9), POOL_ACCEPT * 2);
  assert.equal(poolSplit(0), 1);
  assert.equal(poolSplit(2), 1 / 3);
  assert.equal(stressed(STRESS_STRAIN), true);
  assert.equal(stressed(STRESS_STRAIN - 1), false);
});

test("linked carriers share strain once an hour, the host's own strain is left alone", () => {
  const { state, host, crew } = party(31);
  crew.forEach(makeCarrier);
  crew[0].mind.strain = 80;
  crew[1].mind.strain = 20;
  host.mind.strain = 10;
  state.step = hour(5) + 1;
  updateHive(state);
  assert.equal(crew[0].mind.strain, 80, "only on the hour");
  state.step = hour(5);
  updateHive(state);
  assert.equal(crew[0].mind.strain, 71);
  assert.equal(crew[1].mind.strain, 29);
  assert.equal(host.mind.strain, 10);
  assert.equal(linkedCarriers(state).length, 2);
});

test("one carrier, a dead carrier or no host: no link", () => {
  const { state, host, crew } = party(31);
  makeCarrier(crew[0]);
  crew[0].mind.strain = 80;
  crew[1].mind.strain = 20;
  state.step = hour(5);
  updateHive(state);
  assert.equal(crew[0].mind.strain, 80, "a lone carrier");
  makeCarrier(crew[1]);
  crew[1].dead = true;
  updateHive(state);
  assert.equal(crew[0].mind.strain, 80, "the dead are not linked");
  crew[1].dead = false;
  state.parasite.adrift = { sinceStep: 0 };
  updateHive(state);
  assert.equal(crew[0].mind.strain, 80, "no host");
  state.parasite.adrift = null;
  host.dead = true;
  updateHive(state);
  assert.equal(crew[0].mind.strain, 80, "dead host");
});

test("a carrier pushed too hard leaks suspicion into every host", () => {
  const { state, host, crew } = party(31);
  crew.forEach(makeCarrier);
  crew[0].mind.strain = 95;
  crew[1].mind.strain = 95;
  state.step = hour(5);
  const before = [host, ...crew].map((a) => a.mind.suspicion);
  updateHive(state);
  [host, ...crew].forEach((a, i) => assert.equal(a.mind.suspicion, (before[i] ?? 0) + STRESS_LEAK));
  crew[0].mind.strain = 0;
  crew[1].mind.strain = 0;
  const calm = host.mind.suspicion;
  state.step = hour(6);
  updateHive(state);
  assert.equal(host.mind.suspicion, calm, "calm carriers leak nothing");
});

test("pooledWith counts other hosts given the same kind of thought lately", () => {
  const { state, host, crew } = party(31);
  makeCarrier(crew[0]);
  state.step = hour(8);
  crew[0].mind.recent.push({ kind: "go", target: null, step: state.step - 10 });
  assert.equal(pooledWith(state, host, "go"), 1);
  assert.equal(pooledWith(state, host, "do"), 0, "a different kind");
  assert.equal(pooledWith(state, crew[0], "go"), 0, "he never counts himself");
  crew[0].mind.recent[0] = { kind: "go", target: null, step: state.step - POOL_WINDOW_STEPS };
  assert.equal(pooledWith(state, host, "go"), 0, "too long ago");
  crew[0].mind.recent[0] = { kind: "go", target: null, step: state.step + 5 };
  assert.equal(pooledWith(state, host, "go"), 0, "not from the future");
  crew[1].mind.recent.push({ kind: "go", target: null, step: state.step - 1 });
  assert.equal(pooledWith(state, host, "go"), 0, "a man who is not a carrier is not in the pool");
});

test("a pooled nudge costs focus, splits the strain and never costs more than a lone one", () => {
  let cheaper = 0;
  for (let seed = 1; seed <= 40; seed++) {
    const lone = party(seed);
    const pool = party(seed);
    makeCarrier(lone.crew[0]); // carriers add upkeep to every nudge, so the baseline has one too
    makeCarrier(pool.crew[0]);
    pool.crew[0].mind.recent.push({ kind: "go", target: null, step: pool.state.step });
    const focus = pool.state.parasite.focus;
    const nudge = (p: { host: ActorState }) =>
      ({ kind: "nudge", actor: p.host.id, nudge: "go", x: p.host.x + 2, y: p.host.y }) as const;
    step(lone.state, [nudge(lone)]);
    step(pool.state, [nudge(pool)]);
    assert.equal(pool.state.parasite.focus, focus - POOL_FOCUS, `seed ${seed}: pooling costs focus`);
    assert.ok(pool.host.mind.strain <= lone.host.mind.strain, `seed ${seed}: strain is never more`);
    if (pool.host.mind.strain < lone.host.mind.strain) cheaper += 1;
  }
  assert.ok(cheaper > 0, "the split makes some nudges cheaper");
});

test("with no focus left a nudge is not pooled", () => {
  for (let seed = 1; seed <= 10; seed++) {
    const lone = party(seed);
    const pool = party(seed);
    makeCarrier(lone.crew[0]);
    makeCarrier(pool.crew[0]);
    pool.crew[0].mind.recent.push({ kind: "go", target: null, step: pool.state.step });
    pool.state.parasite.focus = POOL_FOCUS - 1;
    const nudge = (p: { host: ActorState }) =>
      ({ kind: "nudge", actor: p.host.id, nudge: "go", x: p.host.x + 2, y: p.host.y }) as const;
    step(lone.state, [nudge(lone)]);
    step(pool.state, [nudge(pool)]);
    assert.equal(pool.state.parasite.focus, POOL_FOCUS - 1, "nothing spent");
    assert.equal(pool.host.mind.strain, lone.host.mind.strain, `seed ${seed}: priced like a lone nudge`);
  }
});
