// The dormant voice (plan.md 15, RESCUE-3): nothing ends, it waits in
// the ground, wakes in someone near a surfacing site, or in a stranger
// when nobody lives.
import assert from "node:assert/strict";
import { test } from "node:test";
import { ADRIFT_WINDOW_STEPS } from "../../src/rules/adrift.ts";
import { DORMANT_SLEEP_STEPS } from "../../src/rules/dormant.ts";
import { applyLeap } from "../../src/sim/adrift.ts";
import type { Command } from "../../src/sim/commands.ts";
import { surfaceSites } from "../../src/sim/dormant.ts";
import { hashState } from "../../src/sim/hash.ts";
import type { ActorState, SimState } from "../../src/sim/state.ts";
import { createState } from "../../src/sim/state.ts";
import { step } from "../../src/sim/step.ts";

function run(state: SimState, steps: number, commands: Command[] = []) {
  const events = [...step(state, commands)];
  for (let n = 1; n < steps; n++) events.push(...step(state, []));
  return events;
}
// A hero with two companions dies, the window runs out: dormant.
function dormantParty(seed = 7): { state: SimState; hero: ActorState; crew: ActorState[] } {
  const state = createState(seed);
  const hero = state.actors[0] as ActorState;
  run(state, 1, [
    { kind: "recruit", actor: hero.id, candidate: 0 },
    { kind: "recruit", actor: hero.id, candidate: 1 },
  ]);
  const crew = state.actors.slice(1);
  hero.needs.hp = 0.001;
  hero.needs.thirst = 0;
  run(state, 200);
  const adrift = state.parasite.adrift;
  assert.ok(adrift && !adrift.dormant);
  adrift.sinceStep = state.step - ADRIFT_WINDOW_STEPS;
  step(state, []);
  assert.ok(state.parasite.adrift?.dormant, "dormant");
  return { state, hero, crew };
}
const sleepOut = (state: SimState): void => {
  const adrift = state.parasite.adrift;
  assert.ok(adrift);
  adrift.sinceStep -= DORMANT_SLEEP_STEPS;
};
const caveOf = (state: SimState) => {
  const site = surfaceSites(state)[0];
  assert.ok(site, "the island has a surfacing site");
  return site;
};

test("the world has places where daimones surface", () => {
  assert.ok(surfaceSites(createState(7)).length > 0);
});


test("a dormant voice wakes in a living colonist, not a stranger", () => {
  const { state, crew } = dormantParty();
  run(state, 3);
  assert.ok(state.parasite.adrift?.dormant, "still asleep");
  const hosts = state.parasite.hosts;
  const before = state.actors.length;
  run(state, 200);
  assert.equal(state.parasite.adrift, null, "awake");
  assert.equal(state.parasite.hosts, hosts + 1);
  assert.equal(state.actors.length, before, "nobody new was spawned");
  assert.ok(crew.some((a) => a.id === state.actors[0]?.id),
    "the new host is one of the living crew");
});


test("distance does not stop the wake, and still no stranger", () => {
  const { state, crew } = dormantParty();
  const site = caveOf(state);
  for (const actor of crew) { actor.x = site.x + 50; actor.y = site.y + 50; }
  const before = state.actors.length;
  run(state, 200);
  assert.equal(state.parasite.adrift, null, "it woke anyway");
  assert.equal(state.actors.length, before, "in a colonist, not a stranger");
  assert.ok(crew.some((a) => a.id === state.actors[0]?.id));
});


test("with nobody alive a stranger comes to the place and takes the voice", () => {
  const state = createState(7);
  const hero = state.actors[0] as ActorState;
  hero.needs.hp = 0.001;
  hero.needs.thirst = 0;
  const events = [];
  for (let n = 0; n < 600 && (n === 0 || state.parasite.adrift); n++) {
    events.push(...step(state, []));
  }
  assert.equal(state.parasite.adrift, null, "woken in the stranger");
  const host = state.actors[0] as ActorState;
  assert.notEqual(host.id, hero.id);
  assert.equal(host.dead, false);
  assert.ok(events.some((e) => e.type === "note" && /wakes in/.test(String((e as { text?: string }).text))));
  const site = caveOf(state);
  assert.ok(Math.hypot(host.x - site.x, host.y - site.y) < 5, "he came to the place");
});

test("a leap is refused while the voice sleeps", () => {
  const { state, crew } = dormantParty();
  const target = crew[0] as ActorState;
  assert.equal(applyLeap(state, target.id, []), "the voice sleeps in the ground");
});

test("the world runs on for days with a dormant voice, and replays match", () => {
  const make = (): SimState => {
    const { state } = dormantParty(11);
    return state;
  };
  const a = make();
  const b = make();
  run(a, 3000);
  run(b, 3000);
  assert.equal(hashState(a), hashState(b));
});
