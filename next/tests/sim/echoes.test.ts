// Echoes (P7f-1, plan.md 8c): on a change of host the new host gains a
// share of the old host's skills as dim memories. A quarter of the xp,
// capped by the voice's level, doubled by a willing hand-over, never
// lowering a skill he already has.
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  ECHO_CAP_PER_LEVEL, ECHO_MIN_GAIN, ECHO_SHARE, HAND_OVER_MULT, echoXp, echoes,
} from "../../src/rules/echoes.ts";
import type { Command } from "../../src/sim/commands.ts";
import { applyEchoes } from "../../src/sim/echoes.ts";
import type { SimEvent } from "../../src/sim/events.ts";
import type { ActorState, SimState } from "../../src/sim/state.ts";
import { createState } from "../../src/sim/state.ts";
import { step } from "../../src/sim/step.ts";

function run(state: SimState, steps: number, commands: Command[] = []) {
  const events = [...step(state, commands)];
  for (let n = 1; n < steps; n++) events.push(...step(state, []));
  return events;
}
function pair(seed = 7): { state: SimState; from: ActorState; to: ActorState } {
  const state = createState(seed);
  const from = state.actors[0] as ActorState;
  run(state, 1, [{ kind: "recruit", actor: from.id, candidate: 0 }]);
  const to = state.actors[1] as ActorState;
  return { state, from, to };
}
const notes = (events: SimEvent[]): string[] =>
  events.flatMap((e) => (e.type === "note" ? [e.text] : []));

test("rules: a quarter of the xp, capped by level, doubled by a hand-over", () => {
  assert.equal(echoXp(40, 4, false), 40 * ECHO_SHARE);
  assert.equal(echoXp(40, 4, true), 40 * ECHO_SHARE * HAND_OVER_MULT);
  assert.equal(echoXp(1000, 1, false), ECHO_CAP_PER_LEVEL, "capped at level 1");
  assert.equal(echoXp(1000, 3, false), ECHO_CAP_PER_LEVEL * 3);
  assert.equal(echoXp(1000, 3.9, false), ECHO_CAP_PER_LEVEL * 3, "whole levels only");
  assert.equal(echoXp(0, 5, false), 0);
  assert.equal(echoXp(-5, 5, false), 0);
  assert.equal(echoXp(Number.NaN, 5, false), 0);
  assert.equal(echoXp(100, Number.NaN, false), 0);
});

test("rules: an echo only lifts, the biggest lift comes first, tiny lifts are dropped", () => {
  const from = { fighting: 200, building: 80, fishing: 2, hunting: 0 };
  const to = { building: 100, fighting: 10 };
  const out = echoes(from, to, 10, false);
  assert.deepEqual(out.map((e) => e.skill), ["fighting"], "building is already better, fishing is too small");
  assert.equal(out[0]?.xp, 50);
  assert.equal(out[0]?.gain, 40);
  assert.ok(ECHO_MIN_GAIN >= 1);
  const tie = echoes({ b: 40, a: 40 }, {}, 10, false);
  assert.deepEqual(tie.map((e) => e.skill), ["a", "b"], "ties go by name");
  assert.deepEqual(echoes({}, { a: 1 }, 3, true), []);
  assert.deepEqual(echoes({ a: 100 }, { a: Number.NaN }, 5, false).map((e) => e.xp), [25], "junk counts as none");
});

test("applying: skills rise, a skill he has beyond the echo stays, one memory line", () => {
  const { state, from, to } = pair();
  state.parasite.level = 4;
  from.skillXp = { fighting: 200, building: 80 };
  to.skillXp = { building: 100 };
  const events: SimEvent[] = [];
  const lifted = applyEchoes(state, from, to, false, events);
  assert.deepEqual(lifted, ["fighting"]);
  assert.equal(to.skillXp.fighting, 50);
  assert.equal(to.skillXp.building, 100, "never lowered");
  assert.equal(from.skillXp.fighting, 200, "the old host keeps his own");
  const lines = notes(events).filter((t) => t.includes("fighting"));
  assert.equal(lines.length, 1);
});

test("applying: a willing hand-over doubles the share; nothing to echo says nothing", () => {
  const { state, from, to } = pair();
  state.parasite.level = 4;
  from.skillXp = { fighting: 200 };
  to.skillXp = {};
  applyEchoes(state, from, to, true, []);
  assert.equal(to.skillXp.fighting, 100);
  const events: SimEvent[] = [];
  const again = applyEchoes(state, from, to, true, events);
  assert.deepEqual(again, [], "a second echo lifts nothing more");
  assert.equal(events.length, 0);
  from.skillXp = {};
  to.skillXp = {};
  assert.deepEqual(applyEchoes(state, from, to, false, events), []);
  assert.equal(events.length, 0);
});

test("a leap into a companion carries the fallen host's skills over", () => {
  const state = createState(7);
  const hero = state.actors[0] as ActorState;
  run(state, 1, [
    { kind: "recruit", actor: hero.id, candidate: 0 },
    { kind: "recruit", actor: hero.id, candidate: 1 },
  ]);
  const mate = state.actors[1] as ActorState;
  mate.rel.bond = 100;
  mate.skillXp = {};
  hero.skillXp = { fighting: 160 };
  hero.needs.hp = 0.001;
  hero.needs.thirst = 0;
  run(state, 200);
  assert.equal(hero.dead, true);
  assert.ok(state.parasite.adrift);
  const cap = ECHO_CAP_PER_LEVEL * state.parasite.level;
  const expected = Math.min(160 * ECHO_SHARE, cap);
  const events: SimEvent[] = [];
  mate.x = hero.x + 0.5; mate.y = hero.y; mate.mood = 90; // close and willing, so the roll is fair
  for (let tries = 0; tries < 5 && state.parasite.adrift; tries++) {
    events.push(...run(state, 1, [{ kind: "leap", target: mate.id }]));
  }
  assert.equal(state.parasite.adrift, null, "the leap landed");
  assert.equal(state.actors[0], mate);
  assert.equal(mate.skillXp.fighting, expected);
  assert.ok(notes(events).some((t) => t.includes("fighting")));
});
