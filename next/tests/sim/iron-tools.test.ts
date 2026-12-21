// Village technology ladder rung 4 (plan.md 16): iron axe, knife and pick,
// gated behind iron, made at a workbench from iron, lasting longer, and
// better at their jobs than the stone ones.
import assert from "node:assert/strict";
import { test } from "node:test";
import { GATED, plantable, prerequisiteKnown } from "../../src/rules/hunch.ts";
import { STEPS_PER_DAY } from "../../src/rules/time-scale.ts";
import {
  TOOLS, axeBonus, bladeOf, knifeBonus, toolDef, toolWork,
} from "../../src/rules/tools.ts";
import { discoverDaily } from "../../src/sim/hunch.ts";
import type { SimEvent } from "../../src/sim/events.ts";
import type { ActorState, SimState } from "../../src/sim/state.ts";
import { allocateId, createVillageState, makeEntity } from "../../src/sim/state.ts";
import { step } from "../../src/sim/step.ts";

const IRON = ["ironaxe", "ironknife", "ironpick"] as const;

function hero(state: SimState): ActorState {
  const actor = state.actors[0] as ActorState;
  actor.needs.hunger = actor.needs.thirst = actor.needs.warmth = actor.needs.energy = 95;
  return actor;
}

// Run a fixed stretch, long enough for the action to finish.
function settle(state: SimState, actor: ActorState): void {
  for (let n = 0; n < 1500; n++) step(state, []);
  assert.equal(actor.action, null, "the job is done");
}

function run(state: SimState, actor: ActorState): void {
  for (let guard = 0; actor.action && guard < 6000; guard++) step(state, []);
}

test("iron tools: twice the stone uses (or better), iron to make, bench work", () => {
  assert.equal(TOOLS.ironaxe?.uses, 2 * (TOOLS.axe?.uses ?? 0));
  assert.equal(TOOLS.ironknife?.uses, 2 * (TOOLS.knife?.uses ?? 0));
  assert.ok((TOOLS.ironpick?.uses ?? 0) >= 60);
  for (const id of IRON) {
    assert.deepEqual(TOOLS[id]?.make, { iron: 2, wood: 1 }, id);
    assert.deepEqual(TOOLS[id]?.repair, { iron: 1 }, id);
    assert.equal(toolDef(id)?.bench, true, id);
  }
});

test("iron tools: gated after iron, so the voice cannot plant them early", () => {
  for (const id of IRON) {
    assert.equal(GATED[id]?.after, "iron", id);
    assert.ok(!prerequisiteKnown(id, ["kiln"]), id);
    assert.ok(!plantable(["kiln"]).includes(id), id);
    assert.ok(plantable(["kiln", "iron"]).includes(id), id);
  }
  assert.ok((GATED.ironaxe?.day ?? 0) > (GATED.iron?.day ?? 99), "later than iron");
});

test("iron tools: the daily check thinks of them only once iron is known", () => {
  const state = createVillageState(3);
  state.heroAuto = true;
  const actor = hero(state);
  const events: SimEvent[] = [];
  state.step = 23 * STEPS_PER_DAY;
  actor.mind.known = ["kiln"];
  discoverDaily(state, actor, events);
  for (const id of IRON) assert.ok(!actor.mind.known.includes(id), `${id} waits for iron`);
  actor.mind.known.push("iron");
  discoverDaily(state, actor, events);
  for (const id of IRON) assert.ok(actor.mind.known.includes(id), `${id} after iron`);
});

test("iron tools: iron stands in for stone, never stacked", () => {
  assert.equal(axeBonus({}), 0);
  assert.equal(axeBonus({ axe: 5 }), 1);
  assert.equal(axeBonus({ axe: 5, ironaxe: 5 }), 2);
  assert.equal(axeBonus({ ironaxe: 0, axe: 5 }), 1, "a broken iron axe does not count");
  assert.equal(knifeBonus({ knife: 5 }), 1);
  assert.equal(knifeBonus({ knife: 5, ironknife: 5 }), 2);
  assert.equal(bladeOf({ axe: 5, ironaxe: 5 }, "ironaxe", "axe"), "ironaxe");
  assert.equal(bladeOf({ axe: 5 }, "ironaxe", "axe"), "axe");
  assert.ok(toolWork({ ironaxe: 0 }, "chop").some((w) => w.tool === "ironaxe" && w.step === "make"));
});

test("iron axe: made at the smithy from iron, and a chop brings in more wood", () => {
  const state = createVillageState(15);
  const actor = hero(state);
  actor.inv.iron = 2;
  actor.inv.wood = 1;
  step(state, [{ kind: "craft", actor: actor.id, recipe: "ironaxe" }]);
  run(state, actor);
  assert.equal(actor.tools.ironaxe, undefined, "no smithy, no iron axe");
  const smithy = makeEntity(allocateId(state), "shelter", actor.x + 0.2, actor.y);
  smithy.species = "forge";
  state.entities.push(smithy);
  step(state, [{ kind: "craft", actor: actor.id, recipe: "ironaxe" }]);
  run(state, actor);
  assert.equal(actor.tools.ironaxe, TOOLS.ironaxe?.uses);
  assert.equal(actor.inv.iron ?? 0, 0, "the iron is spent");
});

function chopped(tool: string | null): { wood: number; left: number | undefined } {
  const state = createVillageState(15);
  const actor = hero(state);
  if (tool) actor.tools[tool] = TOOLS[tool]?.uses ?? 1;
  const tree = state.entities.filter((e) => e.kind === "tree")
    .sort((p, q) => Math.hypot(p.x - actor.x, p.y - actor.y) - Math.hypot(q.x - actor.x, q.y - actor.y))[0];
  assert.ok(tree);
  actor.x = tree.x - 0.3;
  actor.y = tree.y;
  step(state, [{ kind: "interact", actor: actor.id, target: tree.id, action: "chop" }]);
  settle(state, actor);
  return { wood: actor.inv.wood ?? 0, left: tool ? actor.tools[tool] : undefined };
}

test("iron axe: one more wood than the stone axe on the same chop, and it wears", () => {
  const bare = chopped(null);
  const stone = chopped("axe");
  const iron = chopped("ironaxe");
  assert.equal(stone.wood, bare.wood + 1);
  assert.equal(iron.wood, bare.wood + 2);
  assert.equal(iron.left, (TOOLS.ironaxe?.uses ?? 0) - 1);
});

function mined(withPick: boolean): { stones: number; pick: number | undefined } {
  const state = createVillageState(5);
  const actor = hero(state);
  const mine = state.entities.find((e) => e.kind === "site" && e.species === "mine");
  assert.ok(mine);
  actor.x = mine.x - 0.3;
  actor.y = mine.y;
  actor.torchUntilStep = state.step + 100000;
  if (withPick) actor.tools.ironpick = TOOLS.ironpick?.uses ?? 1;
  const before = actor.inv.stones ?? 0;
  step(state, [{ kind: "interact", actor: actor.id, target: mine.id, action: "gather" }]);
  settle(state, actor);
  return { stones: (actor.inv.stones ?? 0) - before, pick: actor.tools.ironpick };
}

test("iron pick: one more stone from a mine gather, and it wears there", () => {
  const bare = mined(false);
  const picked = mined(true);
  assert.equal(picked.stones, bare.stones + 1);
  assert.equal(picked.pick, (TOOLS.ironpick?.uses ?? 0) - 1);
});
