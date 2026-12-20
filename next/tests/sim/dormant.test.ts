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

test("a companion at a surfacing site wakes it, but not before its sleep is over", () => {
  const { state, crew } = dormantParty();
  const [a, b] = crew as [ActorState, ActorState];
  const site = caveOf(state);
  b.x = site.x + 40; b.y = site.y;
  a.x = site.x; a.y = site.y; a.dead = false;
  run(state, 3);
  assert.ok(state.parasite.adrift?.dormant, "still asleep");
  sleepOut(state);
  const hosts = state.parasite.hosts;
  a.x = site.x; a.y = site.y;
  run(state, 2);
  assert.equal(state.parasite.adrift, null, "awake");
  assert.equal(state.actors[0]?.id, a.id, "in the one who came near");
  assert.equal(state.parasite.hosts, hosts + 1);
  assert.equal(state.escape.over, false);
});

test("someone far from every site does not wake it", () => {
  const { state, crew } = dormantParty();
  sleepOut(state);
  const site = caveOf(state);
  for (const actor of crew) { actor.x = site.x + 50; actor.y = site.y + 50; }
  run(state, 5);
  assert.ok(state.parasite.adrift?.dormant);
});

test("with nobody alive a stranger comes to the place and takes the voice", () => {
  const state = createState(7);
  const hero = state.actors[0] as ActorState;
  hero.needs.hp = 0.001;
  hero.needs.thirst = 0;
  run(state, 200);
  const adrift = state.parasite.adrift;
  assert.ok(adrift?.dormant);
  run(state, 50);
  assert.ok(state.parasite.adrift?.dormant, "no one comes before the wait is up");
  sleepOut(state);
  adrift.dormant = { strangerAt: state.step + 5 };
  const events = run(state, 10);
  assert.equal(state.parasite.adrift, null);
  const host = state.actors[0] as ActorState;
  assert.notEqual(host.id, hero.id);
  assert.equal(host.dead, false);
  assert.equal(host.kind, "hero");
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
  assert.equal(a.escape.over, false);
  assert.equal(hashState(a), hashState(b));
});
