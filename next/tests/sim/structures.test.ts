import assert from "node:assert/strict";
import { test } from "node:test";
import { beastPassable, passable } from "../../src/rules/terrain.ts";
import { smithNear } from "../../src/sim/camp.ts";
import { enterNewPlay } from "../../src/sim/enter-play.ts";
import { wellCount } from "../../src/sim/cool-store.ts";
import { createState } from "../../src/sim/state.ts";
import { step } from "../../src/sim/step.ts";

function build(recipe: string) {
  const state = createState(3);
  enterNewPlay(state);
  const hero = state.actors[0]!;
  state.entities = [];
  state.actors = [hero];
  for (let j = 0; j < state.world.height; j++) state.world.tiles[j] = "G".repeat(state.world.width);
  Object.assign(hero.inv, { wood: 20, stones: 20, clay: 5 });
  state.learnedTier = 1;
  const x = Math.floor(hero.x) + 2;
  const y = Math.floor(hero.y);
  step(state, [{ kind: "place", actor: hero.id, recipe, x, y }]);
  for (let n = 0; n < 2000 && (hero.action || hero.order); n++) step(state, []);
  return { state, hero, x, y };
}

test("a wall stops people and beasts, a gate only beasts, and a hammer opens them", () => {
  const wall = build("wall");
  assert.equal(passable(wall.state.world, wall.x, wall.y), false);
  const gate = build("gate");
  assert.equal(passable(gate.state.world, gate.x, gate.y), true);
  assert.equal(beastPassable(gate.state.world, gate.x, gate.y), false);
  wall.hero.tools.hammer = 5;
  const id = wall.state.entities.find((e) => e.kind === "wall")!.id;
  step(wall.state, [{ kind: "demolish", actor: wall.hero.id, target: id }]);
  assert.equal(passable(wall.state.world, wall.x, wall.y), true);
});

test("a built well gives water and a built forge serves as a smithy", () => {
  assert.equal(wellCount(build("well").state), 1);
  const { state, hero, x, y } = build("forge");
  assert.equal(smithNear(state, { ...hero, x: x + 0.5, y: y + 0.5 }), true);
});
