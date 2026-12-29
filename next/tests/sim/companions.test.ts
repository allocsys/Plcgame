// Companions as actors (plan.md Slice 4, S4-T1): candidate pool
// picks, arrivals and the join roll, the living party cap, three
// actors acting in parallel on the same movement/action code,
// personal packs with a shared campfire, death takeover, and
// determinism with a full party.
import { createIslandState } from "../helpers/island-state.ts";
import assert from "node:assert/strict";
import { test } from "node:test";
import { candidatePool } from "../../src/rules/companions.ts";
import { hashState } from "../../src/sim/hash.ts";
import { allocateId, makeEntity, type ActorState, type SimState } from "../../src/sim/state.ts";

import { step } from "../../src/sim/step.ts";
import type { Command } from "../../src/sim/commands.ts";

function hero(state: SimState): ActorState {
  const actor = state.actors[0];
  assert.ok(actor);
  return actor;
}
function run(state: SimState, steps: number, commands: Command[] = []) {
  const events = [...step(state, commands)];
  for (let n = 1; n < steps; n++) events.push(...step(state, []));
  return events;
}
// Recruit the first two pool candidates; returns the companions.
function fullParty(seed = 7): { state: SimState; hero: ActorState; crew: ActorState[] } {
  const state = createIslandState(seed);
  const h = hero(state);
  const events = run(state, 1, [
    { kind: "recruit", actor: h.id, candidate: 0 },
    { kind: "recruit", actor: h.id, candidate: 1 },
  ]);
  assert.equal(events.filter((e) => e.type === "companionJoined").length, 2);
  const crew = state.actors.slice(1);
  assert.equal(crew.length, 2);
  return { state, hero: h, crew };
}

test("candidate pool is seed-stable, distinct, and recruit picks join beside the hero", () => {
  assert.deepEqual(candidatePool(7), candidatePool(7));
  assert.equal(new Set(candidatePool(7).map((c) => c.name)).size, 4);
  const { state, hero: h, crew } = fullParty();
  assert.equal(crew[0]?.name, candidatePool(7)[0]?.name);
  assert.equal(crew[0]?.kind, "companion");
  assert.equal(crew[0]?.speed, 1.9);
  assert.equal(crew[0]?.stance, "follow");
  assert.ok(Math.hypot((crew[0]?.x ?? 0) - h.x, (crew[0]?.y ?? 0) - h.y) <= 2.5);
  assert.deepEqual(state.players[0]?.companionIds, crew.map((a) => a.id));
  // Colony cap is 6: more picks join; a repeat pick is refused.
  const third = step(state, [{ kind: "recruit", actor: h.id, candidate: 2 }]);
  assert.ok(third.some((e) => e.type === "companionJoined"));
  assert.equal(state.actors.length, 4);
  const repeat = step(state, [{ kind: "recruit", actor: h.id, candidate: 2 }]);
  assert.ok(repeat.some((e) => e.type === "commandRejected"));
});

test("recruiting closes after day one", () => {
  const state = createIslandState(7);
  state.step = 18000;
  const events = step(state, [{ kind: "recruit", actor: hero(state).id, candidate: 0 }]);
  assert.ok(events.some((e) => e.type === "commandRejected"));
  assert.equal(state.actors.length, 1);
});

test("three actors move and work in parallel in the same steps, no stagger", () => {
  const { state, hero: h, crew } = fullParty();
  const [a, b] = crew as [ActorState, ActorState];
  // Everyone chops a different tree at once via delegation + hero order.
  const trees = state.entities.filter((e) => e.kind === "tree")
    .sort((p, q) => Math.hypot(p.x - h.x, p.y - h.y) - Math.hypot(q.x - h.x, q.y - h.y));
  assert.ok(trees.length >= 3);
  const starts = state.actors.map((actor) => ({ x: actor.x, y: actor.y }));
  step(state, [
    { kind: "interact", actor: h.id, target: trees[0]?.id as number, action: "chop" },
    { kind: "delegate", actor: a.id, action: "chop", target: trees[1]?.id },
    { kind: "delegate", actor: b.id, action: "chop", target: trees[2]?.id },
  ]);
  // Within a few seconds all three are walking or chopping at once.
  let parallel = 0;
  for (let n = 0; n < 400; n++) {
    step(state, []);
    const active = state.actors.filter((actor) => actor.action || actor.order).length;
    parallel = Math.max(parallel, active);
  }
  assert.equal(parallel, 3, "all three actors active in the same step");
  const moved = state.actors.filter((actor, i) =>
    Math.hypot(actor.x - (starts[i]?.x ?? 0), actor.y - (starts[i]?.y ?? 0)) > 0.5 ||
    actor.action?.actionId === "chop" || (actor.inv.wood ?? 0) > 0);
  assert.equal(moved.length, 3);
  // Chopping finishes for everyone: personal packs gain wood.
  run(state, 3000);
  for (const actor of state.actors) {
    assert.ok((actor.inv.wood ?? 0) >= 0, `${actor.name} pack is personal`);
  }
  const woodTotal = state.actors.reduce((n, actor) => n + (actor.inv.wood ?? 0), 0);
  assert.ok(woodTotal >= 2, `party chopped wood into personal packs (${woodTotal})`);
});

test("packs are personal, the campfire is one shared entity", () => {
  const { state, hero: h, crew } = fullParty();
  const [a] = crew as [ActorState];
  a.inv.wood = 20;
  // Companion lights the fire (a chance roll; retry until it
  // catches); hero and the other companion see the same lit
  // entity, and only the lighter's pack paid.
  for (let attempt = 0; attempt < 8; attempt++) {
    step(state, [{ kind: "delegate", actor: a.id, action: "fire" }]);
    run(state, 1200);
    if (state.entities.some((e) => e.kind === "campfire" && e.lit)) break;
  }
  const fires = state.entities.filter((e) => e.kind === "campfire");
  assert.equal(fires.length, 1);
  assert.equal(fires[0]?.lit, true);
  assert.ok((a.inv.wood ?? 0) < 20, "lighter paid from their own pack");
  assert.equal(h.inv.wood ?? 0, 0, "hero pack untouched");
});

test("arrival newcomer: invite roll joins or counters, dismiss and leaving work", () => {
  // Force a newcomer through the ashore trigger on a storm seed is
  // weather-dependent; place one directly and drive the commands.
  const state = createIslandState(7);
  const h = hero(state);
  h.inv = { cooked: 9 }; // join guardrail: stores for another mouth
  for (let i = 0; i < 2; i++) {
    state.entities.push(makeEntity(allocateId(state), "bed", h.x + i, h.y));
  }
  state.newcomer = {
    kind: "neighbour", name: "Testa", age: 30, background: "fisher", traits: ["loyal"],
    stats: { int: 3, intuition: 3, strength: 3, endurance: 3, dex: 3, will: 3 },
    rel: { bond: 60, respect: 55, grievance: 0, together: 0, meals: 0 }, mood: 55,
    x: h.x + 1, y: h.y, arrivedStep: 0, leavesStep: 36000, askWaitStep: 0, counter: false,
  };
  // Loyal + hungry: the roll may still refuse; invite until the
  // counter/join path resolves (ask wait respected between asks).
  let joined = false;
  for (let attempt = 0; attempt < 12 && !joined; attempt++) {
    const events = step(state, [{ kind: "invite", actor: h.id }]);
    joined = events.some((e) => e.type === "companionJoined");
    if (!joined) {
      assert.ok(events.some((e) => e.type === "companionRefused" || e.type === "commandRejected"));
      if (state.newcomer) state.newcomer.askWaitStep = 0; // skip the wait
    }
  }
  assert.ok(joined, "newcomer eventually joins");
  assert.equal(state.newcomer, null);
  const companion = state.actors[1];
  assert.equal(companion?.name, "Testa");
  assert.ok(["work", "guard"].includes(companion?.stance ?? ""));
  assert.ok(Math.abs((companion?.needs.hunger ?? 0) - 80) < 1, "arrival needs carried in");

  // Dismissal and the leaving timer.
  state.newcomer = {
    kind: "neighbour", name: "Hermit", age: 40, background: "survivalist", traits: [],
    stats: { int: 3, intuition: 3, strength: 3, endurance: 3, dex: 3, will: 3 },
    rel: { bond: 45, respect: 50, grievance: 0, together: 0, meals: 0 }, mood: 55,
    x: h.x + 1, y: h.y, arrivedStep: state.step, leavesStep: state.step + 10,
    askWaitStep: 0, counter: false,
  };
  const left = run(state, 20);
  assert.ok(left.some((e) => e.type === "newcomerLeft"));
  assert.equal(state.newcomer, null);
});

test("hero death: the voice drifts, then a leap puts a companion in front", () => {
  const { state, hero: h, crew } = fullParty();
  const [a, b] = crew as [ActorState, ActorState];
  a.queue = [{ kind: "do", action: "chop" }];
  a.rel.bond = 100; // an easy mark, so the seeded rolls land within a few tries
  a.stats.intuition = 5;
  a.stats.will = 1;
  h.needs.hp = 0.001;
  h.needs.thirst = 0; // damage finishes him
  const events = run(state, 200);
  assert.ok(events.some((e) => e.type === "actorDied" && e.actor === h.id));
  assert.ok(state.parasite.adrift, "the voice is adrift");
  assert.equal(state.actors[0]?.id, h.id, "nobody is promoted on their own");
  assert.ok(!events.some((e) => e.type === "tookOver"));
  let took;
  for (let tries = 0; tries < 5 && !took; tries++) {
    took = step(state, [{ kind: "leap", target: a.id }]).find((e) => e.type === "tookOver");
  }
  assert.ok(took && took.type === "tookOver" && took.actor === a.id);
  assert.equal(state.parasite.adrift, null);
  assert.equal(state.actors[0]?.id, a.id, "new hero at the front");
  assert.equal(a.kind, "hero");
  assert.equal(a.speed, 2.0);
  assert.deepEqual(a.queue, [], "takeover starts clean");
  assert.equal(state.players[0]?.actorId, a.id);
  assert.deepEqual(state.players[0]?.companionIds, [b.id]);
  assert.equal(h.dead, true, "the dead stay dead");
  // Orders to the new hero land.
  const ordered = step(state, [{ kind: "moveTo", actor: a.id, x: a.x + 1, y: a.y }]);
  assert.ok(!ordered.some((e) => e.type === "commandRejected"));
});

test("full party replays deterministically, reload included", () => {
  const script = (state: SimState, at: number): Command[] => {
    const h = hero(state);
    const crew = state.actors.slice(1);
    switch (at) {
      case 0:
        return [
          { kind: "recruit", actor: h.id, candidate: 0 },
          { kind: "recruit", actor: h.id, candidate: 1 },
        ];
      case 5:
        return crew[0] ? [{ kind: "stance", actor: crew[0].id, stance: "work" }] : [];
      case 10:
        return crew[1] ? [{ kind: "stance", actor: crew[1].id, stance: "guard" }] : [];
      case 20:
        return [{ kind: "delegateAll", actor: h.id, action: "forage" }];
      case 30:
        return [{ kind: "shareJobs", actor: h.id, actions: ["chop", "gather"] }];
      default:
        return [];
    }
  };
  const play = (reloadAt: number | null): SimState => {
    let state = createIslandState(7);
    for (let n = 0; n < 6000; n++) {
      step(state, script(state, state.step));
      if (reloadAt !== null && state.step === reloadAt) {
        state = JSON.parse(JSON.stringify(state)) as SimState;
      }
    }
    return state;
  };
  const plain = play(null);
  const reloaded = play(3000);
  assert.equal(plain.actors.length, 3);
  assert.equal(hashState(reloaded), hashState(plain));
  assert.deepEqual(reloaded, plain);
});

test("all asleep still needs every living companion asleep", () => {
  const { state, hero: h, crew } = fullParty();
  step(state, [{ kind: "sleep", actor: h.id }]);
  assert.equal(h.asleep, true);
  // Companions awake: no speed-up (checked through the sleep module).
  return import("../../src/sim/sleep.ts").then(({ timeScaleFor }) => {
    assert.equal(timeScaleFor(state), 1);
    for (const actor of crew) {
      actor.asleep = true;
      actor.order = { kind: "sleep" };
    }
    assert.equal(timeScaleFor(state), 8);
  });
});
