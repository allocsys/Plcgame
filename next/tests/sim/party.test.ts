// Companion behaviour (plan.md Slice 4, S4-T2): the queue
// acceptance choices (urgent needs first between jobs; a task
// under way is not interrupted; stance and split orders clear the
// queue), delegation and group delegation, followers lending a
// hand, camp sense (no second fire), claims, and autonomy.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { Command } from "../../src/sim/commands.ts";
import type { ActorState, SimState } from "../../src/sim/state.ts";
import { createState } from "../../src/sim/state.ts";
import { step } from "../../src/sim/step.ts";

function setup(seed = 7): { state: SimState; hero: ActorState; crew: ActorState[] } {
  const state = createState(seed);
  const hero = state.actors[0] as ActorState;
  step(state, [
    { kind: "recruit", actor: hero.id, candidate: 0 },
    { kind: "recruit", actor: hero.id, candidate: 1 },
  ]);
  return { state, hero, crew: state.actors.slice(1) };
}
function run(state: SimState, steps: number) {
  const events = [];
  for (let n = 0; n < steps; n++) events.push(...step(state, []));
  return events;
}
function runUntil(state: SimState, pred: () => boolean, max = 20000): boolean {
  for (let n = 0; n < max; n++) {
    if (pred()) return true;
    step(state, []);
  }
  return pred();
}

test("queue: urgent needs go first between jobs, the queue waits", () => {
  const { state, crew } = setup();
  const a = crew[0] as ActorState;
  // Thirsty with carried water, and a chop queued: drink first.
  a.needs.thirst = 10;
  a.water.clean = 2;
  a.inv.flask = 1;
  step(state, [{ kind: "queueJob", actor: a.id, action: "chop" }]);
  assert.equal(a.queue.length, 1, "queued job waits behind the urgent need");
  assert.ok(runUntil(state, () => a.action?.actionId === "drink", 200),
    "urgent drink starts before the queued chop");
  // After drinking, the queued chop is taken up.
  assert.ok(runUntil(state, () =>
    a.task?.act === "chop" && a.task.ordered, 3000), "queued chop follows");
  assert.equal(a.queue.length, 0);
  assert.ok(a.needs.thirst > 10, "thirst answered");
});

test("queue: a task under way is not interrupted by needs or the queue", () => {
  const { state, crew } = setup();
  const a = crew[0] as ActorState;
  step(state, [{ kind: "delegate", actor: a.id, action: "chop" }]);
  assert.ok(runUntil(state, () => a.action?.actionId === "chop", 3000), "chop under way");
  const progress = a.action?.progressSteps ?? 0;
  // Starving now, with food in the pack and a job queued: the chop
  // still finishes first.
  a.needs.hunger = 5;
  a.inv.berries = 3;
  step(state, [{ kind: "queueJob", actor: a.id, action: "forage" }]);
  run(state, 100);
  assert.equal(a.action?.actionId, "chop", "chop not interrupted");
  assert.ok((a.action?.progressSteps ?? 0) > progress, "chop kept progressing");
  // Between jobs the urgent eat beats the queued forage.
  assert.ok(runUntil(state, () => a.action?.actionId === "eat", 3000),
    "urgent eat first between jobs");
  assert.equal(a.queue.length, 1, "forage still queued");
});

test("queue: stance and split orders clear the queue", () => {
  const { state, crew } = setup();
  const [a, b] = crew as [ActorState, ActorState];
  for (const actor of [a, b]) {
    step(state, [
      { kind: "queueJob", actor: actor.id, action: "chop" },
      { kind: "queueJob", actor: actor.id, action: "forage" },
    ]);
    // One may have been taken up at once; line up more behind work.
    step(state, [{ kind: "queueJob", actor: actor.id, action: "gather" }]);
    assert.ok(actor.queue.length >= 1);
  }
  const stanceEvents = step(state, [{ kind: "stance", actor: a.id, stance: "guard" }]);
  assert.ok(stanceEvents.some((e) => e.type === "stanceSet"));
  assert.deepEqual(a.queue, [], "stance cleared the queue");
  assert.equal(a.stance, "guard");
  step(state, [{ kind: "split", actor: b.id }]);
  assert.deepEqual(b.queue, [], "split cleared the queue");
  assert.equal(b.stance, "work");
});

test("queue is capped and infeasible queued jobs drop with a note", () => {
  const { state, crew } = setup();
  const a = crew[0] as ActorState;
  // Keep them engaged so jobs line up instead of starting.
  step(state, [{ kind: "delegate", actor: a.id, action: "chop" }]);
  let rejected = 0;
  for (let n = 0; n < 8; n++) {
    const events = step(state, [{ kind: "queueJob", actor: a.id, action: "forage" }]);
    if (events.some((e) => e.type === "commandRejected")) rejected += 1;
  }
  assert.ok(a.queue.length <= 5);
  assert.ok(rejected >= 1, "queue cap refuses");
  // Infeasible: cook with nothing raw and no fire drops, next tried.
  const b = crew[1] as ActorState;
  b.queue = [];
  step(state, [{ kind: "stance", actor: b.id, stance: "guard" }]);
  b.queue = [{ kind: "do", action: "cook" }, { kind: "rest" }];
  b.task = null;
  b.order = null;
  b.action = null;
  b.decideStep = state.step;
  const events = run(state, 5);
  assert.ok(events.some((e) => e.type === "note" && e.text.includes("skipping")),
    "infeasible queued job dropped with a note");
});

test("delegation orders one companion; group delegation shares the spot", () => {
  const { state, hero, crew } = setup();
  const [a, b] = crew as [ActorState, ActorState];
  const events = step(state, [{ kind: "delegate", actor: a.id, action: "forage" }]);
  assert.ok(!events.some((e) => e.type === "commandRejected"));
  assert.equal(a.task?.act, "forage");
  assert.equal(a.task?.ordered, true);
  // Everyone chops: both companions on the same tree (together).
  step(state, [{ kind: "delegateAll", actor: hero.id, action: "chop" }]);
  assert.equal(a.task?.act, "chop");
  assert.equal(b.task?.act, "chop");
  assert.ok(a.task?.target !== null && a.task?.target === b.task?.target,
    "group delegation shares one target");
  assert.equal(a.task?.claim, null, "together takes no claim");
  // Share jobs out: two different jobs, one each.
  step(state, [{ kind: "shareJobs", actor: hero.id, actions: ["gather", "forage"] }]);
  const acts = crew.map((actor) =>
    actor.task?.act ?? actor.queue[0]?.kind);
  assert.ok(acts.includes("gather") || crew.some((actor) =>
    actor.queue.some((q) => q.kind === "do" && q.action === "gather")));
});

test("claims: two working companions do not strip one spot", () => {
  const { state, crew } = setup();
  for (const actor of crew) {
    step(state, [{ kind: "stance", actor: actor.id, stance: "work" }]);
  }
  // Let autonomy assign; gather targets must differ when both gather.
  let checked = false;
  for (let n = 0; n < 600 && !checked; n++) {
    step(state, []);
    const [a, b] = crew as [ActorState, ActorState];
    if (a.task?.claim && b.task?.claim) {
      assert.notEqual(a.task.claim, b.task.claim, "claims differ");
      checked = true;
    }
  }
  assert.ok(checked, "both companions claimed work");
});

test("follow stance follows and lends a hand with the hero's work", () => {
  const { state, hero, crew } = setup();
  const a = crew[0] as ActorState;
  const b = crew[1] as ActorState;
  step(state, [{ kind: "stance", actor: b.id, stance: "guard" }]);
  // Hero chops a tree; the follower beside him chops too.
  const tree = state.entities.filter((e) => e.kind === "tree")
    .sort((p, q) => Math.hypot(p.x - hero.x, p.y - hero.y) - Math.hypot(q.x - hero.x, q.y - hero.y))[0];
  assert.ok(tree);
  step(state, [{ kind: "interact", actor: hero.id, target: tree.id, action: "chop" }]);
  assert.ok(runUntil(state, () => hero.action?.actionId === "chop", 3000));
  assert.ok(runUntil(state, () =>
    a.task?.act === "chop" && a.task.reason === "lending a hand", 3000),
    `follower lends a hand (task: ${a.task?.act} ${a.task?.reason})`);
  // Hero walks off: the follower drops the odd job and keeps up.
  const far = { x: hero.x + 6, y: hero.y };
  step(state, [{ kind: "moveTo", actor: hero.id, x: far.x, y: far.y }]);
  run(state, 1200);
  assert.ok(Math.hypot(a.x - hero.x, a.y - hero.y) < 4,
    `follower kept up (${Math.hypot(a.x - hero.x, a.y - hero.y).toFixed(1)} tiles behind)`);
});

test("guard stance keeps camp and tends the fire", () => {
  const { state, hero, crew } = setup();
  const a = crew[0] as ActorState;
  // A lit fire at camp, burning low; guard has wood.
  const fire = {
    id: 9001, kind: "campfire", x: hero.x, y: hero.y, tile: "", stocks: {},
    lit: true, fuelSteps: 1200, item: null, count: 0, species: null,
    homeX: hero.x, homeY: hero.y, heading: 0, animalMode: "", modeSteps: 0,
    setStep: 0, usesLeft: 0, hut: false, cap: 1, ins: 0, level: 0,
    plantedStep: -1, doneStep: -1, stored: [], seen: false, looted: false,
    drying: [], hull: 100, size: 1, signal: false,
  };
  state.entities.push(fire);
  a.x = hero.x;
  a.y = hero.y + 4;
  a.inv.wood = 3;
  step(state, [{ kind: "stance", actor: a.id, stance: "guard" }]);
  assert.ok(runUntil(state, () =>
    a.task?.act === "stoke" || Math.hypot(a.x - hero.x, a.y - hero.y) <= 3.5, 4000),
    "guard returns to camp / stokes");
  assert.ok(runUntil(state, () => fire.fuelSteps > 2500, 8000), "fire stoked");
});

test("camp sense: no second fire while one burns in range", () => {
  const { state, hero, crew } = setup();
  const [a, b] = crew as [ActorState, ActorState];
  const fire = {
    id: 9002, kind: "campfire", x: hero.x, y: hero.y, tile: "", stocks: {},
    lit: true, fuelSteps: 5000, item: null, count: 0, species: null,
    homeX: hero.x, homeY: hero.y, heading: 0, animalMode: "", modeSteps: 0,
    setStep: 0, usesLeft: 0, hut: false, cap: 1, ins: 0, level: 0,
    plantedStep: -1, doneStep: -1, stored: [], seen: false, looted: false,
    drying: [], hull: 100, size: 1, signal: false,
  };
  state.entities.push(fire);
  a.inv.wood = 6;
  b.inv.wood = 6;
  // Ordered to light a fire beside a burning one: redirected.
  step(state, [{ kind: "delegate", actor: a.id, action: "fire" }]);
  assert.notEqual(a.task?.act, "fire", "redirected away from a duplicate fire");
  // Everyone light a fire: still no second fire task.
  step(state, [{ kind: "delegateAll", actor: hero.id, action: "fire" }]);
  for (const actor of crew) assert.notEqual(actor.task?.act, "fire");
  run(state, 3000);
  assert.equal(state.entities.filter((e) => e.kind === "campfire").length, 1,
    "still one campfire");
});

test("work autonomy: companions feed themselves and stock the camp", () => {
  const { state, crew } = setup();
  for (const actor of crew) {
    actor.needs.hunger = 30;
    actor.needs.thirst = 30;
    step(state, [{ kind: "stance", actor: actor.id, stance: "work" }]);
  }
  const before = crew.map((actor) => ({ ...actor.inv }));
  run(state, 12000); // ten real minutes of autonomy
  for (const [i, actor] of crew.entries()) {
    assert.equal(actor.dead, false, `${actor.name} alive`);
    assert.ok(actor.needs.thirst > 5, `${actor.name} drank (${actor.needs.thirst.toFixed(0)})`);
    const gained = Object.keys(actor.inv).some(
      (k) => (actor.inv[k] ?? 0) > (before[i]?.[k] ?? 0));
    const ateOrDrank = actor.needs.hunger > 10;
    assert.ok(gained || ateOrDrank, `${actor.name} gathered or ate`);
  }
});
