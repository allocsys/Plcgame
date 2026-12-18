// Signs (P7d-3, plan.md 8c): the voice stirs a real thing near the host.
// Costs focus, no strain, a cooldown, suspicion only on repeats or
// witnesses; he reads it as his own idea.
import assert from "node:assert/strict";
import { test } from "node:test";
import { FOCUS_CAP_BASE } from "../../src/rules/focus.ts";
import { cleanParasite } from "../../src/rules/parasite.ts";
import {
  SIGN_COOLDOWN_STEPS, SIGN_FOCUS, SIGN_RANGE, SIGN_REPEAT_STEPS, SIGN_REPEAT_SUSPICION,
  signFlavour, signRefusal, signRepeats, signable,
} from "../../src/rules/signs.ts";
import { makeEntity } from "../../src/sim/entity-state.ts";
import { hashState } from "../../src/sim/hash.ts";
import { parseSave, serializeSave } from "../../src/sim/save.ts";
import { createState } from "../../src/sim/state.ts";
import type { SimState } from "../../src/sim/state.ts";
import { step } from "../../src/sim/step.ts";

function withThing(state: SimState, kind: string, dx: number): number {
  const host = state.actors[0];
  assert.ok(host);
  const id = Math.max(0, ...state.entities.map((e) => e.id)) + 1;
  state.entities.push(makeEntity(id, kind, host.x + dx, host.y));
  return id;
}

const reasons = (events: ReturnType<typeof step>): string[] =>
  events.flatMap((e) => e.type === "commandRejected" ? [e.reason] : []);

test("rules: only stirrable kinds, in range, with focus and off cooldown", () => {
  const ok = { kind: "bush", distance: 3, focus: SIGN_FOCUS, sinceLast: null };
  assert.equal(signRefusal(ok), null);
  assert.ok(signRefusal({ ...ok, kind: "campfire" }));
  assert.ok(signRefusal({ ...ok, distance: SIGN_RANGE + 1 }));
  assert.ok(signRefusal({ ...ok, distance: Number.NaN }));
  assert.ok(signRefusal({ ...ok, focus: SIGN_FOCUS - 1 }));
  assert.ok(signRefusal({ ...ok, sinceLast: SIGN_COOLDOWN_STEPS - 1 }));
  assert.equal(signRefusal({ ...ok, sinceLast: SIGN_COOLDOWN_STEPS }), null);
  assert.equal(signable("bush"), true);
  assert.equal(signable("constructor"), false, "no prototype keys");
  assert.notEqual(signFlavour("water"), signFlavour("tree"));
  assert.equal(signRepeats(null), false);
  assert.equal(signRepeats(SIGN_REPEAT_STEPS - 1), true);
  assert.equal(signRepeats(SIGN_REPEAT_STEPS), false);
  assert.ok(SIGN_COOLDOWN_STEPS < SIGN_REPEAT_STEPS);
});

test("a sign costs focus and no strain, and he follows it up as his own idea", () => {
  const state = createState(41);
  const host = state.actors[0];
  assert.ok(host);
  const bush = withThing(state, "bush", 3);
  const strain = host.mind.strain;
  const events = step(state, [{ kind: "sign", target: bush }]);
  assert.deepEqual(reasons(events), []);
  assert.equal(state.parasite.focus, FOCUS_CAP_BASE - SIGN_FOCUS);
  assert.equal(host.mind.strain, strain, "no strain");
  assert.equal(state.parasite.lastSign, 0);
  assert.ok(events.some((e) => e.type === "note" && e.text === signFlavour("bush")));
  const pending = host.mind.pending;
  assert.ok(pending);
  assert.equal(pending.act.t, "do");
  assert.equal(pending.waitIdle, true, "he gets round to it when idle");
  assert.equal(pending.kind, "do");
  assert.equal(host.mind.suspicion, 0, "a first sign is quiet");
});

test("refused when there is nothing to stir, it is too far, or the voice is empty", () => {
  const state = createState(42);
  const campfire = withThing(state, "campfire", 2);
  const far = withThing(state, "bush", SIGN_RANGE + 5);
  const near = withThing(state, "bush", 2);
  assert.equal(reasons(step(state, [{ kind: "sign", target: 999999 }])).length, 1, "no such thing");
  assert.equal(reasons(step(state, [{ kind: "sign", target: campfire }])).length, 1, "not stirrable");
  assert.equal(reasons(step(state, [{ kind: "sign", target: far }])).length, 1, "too far");
  state.parasite.focus = SIGN_FOCUS - 1;
  assert.equal(reasons(step(state, [{ kind: "sign", target: near }])).length, 1, "no focus");
  assert.equal(state.parasite.focus, SIGN_FOCUS - 1, "nothing was spent");
  assert.equal(state.parasite.lastSign, null);
});

test("a cooldown between signs, and a repeat inside the window raises suspicion", () => {
  const state = createState(43);
  const host = state.actors[0];
  assert.ok(host);
  const bush = withThing(state, "bush", 2);
  const water = withThing(state, "water", 2);
  step(state, [{ kind: "sign", target: bush }]);
  host.mind.pending = null;
  assert.equal(reasons(step(state, [{ kind: "sign", target: water }])).length, 1, "cooldown");
  state.step += SIGN_COOLDOWN_STEPS;
  state.parasite.focus = 100;
  const before = host.mind.suspicion;
  host.mind.pending = null;
  assert.deepEqual(reasons(step(state, [{ kind: "sign", target: water }])), []);
  assert.ok(host.mind.suspicion > before, "a second sign so soon looks odd");
  assert.ok(host.mind.suspicion - before <= SIGN_REPEAT_SUSPICION + 0.001);
});

test("a pressing need of his own, a waiting thought, sleep or no host stop it, spending nothing", () => {
  const state = createState(44);
  const host = state.actors[0];
  assert.ok(host);
  const bush = withThing(state, "bush", 2);

  host.needs.thirst = 2;
  assert.equal(reasons(step(state, [{ kind: "sign", target: bush }])).length, 1, "he must drink first");
  host.needs.thirst = 100;

  host.mind.pending = { kind: "go", act: { t: "sleep" }, due: 99999, waitIdle: false, until: 99999 };
  assert.equal(reasons(step(state, [{ kind: "sign", target: bush }])).length, 1, "a thought is waiting");
  host.mind.pending = null;

  host.asleep = true;
  assert.equal(reasons(step(state, [{ kind: "sign", target: bush }])).length, 1, "asleep");
  host.asleep = false;

  state.parasite.adrift = { sinceStep: state.step };
  assert.equal(reasons(step(state, [{ kind: "sign", target: bush }])).length, 1, "no host");
  assert.equal(state.parasite.focus, FOCUS_CAP_BASE, "nothing was ever spent");
  assert.equal(state.parasite.lastSign, null);
});

test("lastSign is saved, backfilled, in the hash, and replays identically", () => {
  assert.equal(cleanParasite({ xp: 0 }).lastSign, null);
  assert.equal(cleanParasite({ xp: 0, lastSign: "x" }).lastSign, null);
  assert.equal(cleanParasite({ xp: 0, lastSign: 120 }).lastSign, 120);

  const a = createState(45);
  const bush = withThing(a, "bush", 2);
  const b = createState(45);
  withThing(b, "bush", 2);
  step(a, [{ kind: "sign", target: bush }]);
  step(b, []);
  assert.notEqual(hashState(a), hashState(b));
  for (let n = 0; n < 100; n++) step(a, []);
  const loaded = parseSave(serializeSave(a));
  assert.ok(loaded.ok);
  assert.equal(loaded.state.parasite.lastSign, 0);
  assert.equal(hashState(loaded.state), hashState(a));
  for (let n = 0; n < 100; n++) {
    step(a, []);
    step(loaded.state, []);
  }
  assert.equal(hashState(loaded.state), hashState(a));
});
