import assert from "node:assert/strict";
import { test } from "node:test";
import { pickTarget } from "../../src/app/target.ts";
import { applyCommand } from "../../src/sim/apply-command.ts";
import { placeReason } from "../../src/sim/place.ts";
import { step } from "../../src/sim/step.ts";
import { createIslandState } from "../helpers/island-state.ts";

test("new play: place a rack, hang food with the main button, collect it dried", () => {
  const state = createIslandState(7);
  state.newPlay = true;
  state.heroAuto = false;
  const hero = state.actors[0]!;
  hero.inv = { wood: 20, fish: 2 };
  hero.stacks = [];
  const spot = [[1, 0], [0, 1], [-1, 0], [0, -1], [1, 1]]
    .map(([i, j]) => ({ x: Math.floor(hero.x) + i! + 0.5, y: Math.floor(hero.y) + j! + 0.5 }))
    .find((s) => !placeReason(state, hero, "rack", s.x, s.y))!;
  const run = () => {
    for (let n = 0; n < 2000 && (hero.order || hero.action); n++) step(state, []);
  };
  applyCommand(state, { kind: "place", actor: hero.id, recipe: "rack", x: spot.x, y: spot.y }, []);
  run();
  const rack = state.entities.find((e) => e.kind === "rack")!;
  const press = () => {
    const target = pickTarget(state, rack.id)!;
    assert.equal(target.reason, null);
    applyCommand(state, { kind: "interact", actor: hero.id, target: target.id, action: target.action }, []);
    run();
    return target.action;
  };
  assert.equal(press(), "dry");
  assert.equal(hero.inv["fish"] ?? 0, 0);
  for (const batch of rack.drying) batch.doneStep = state.step;
  assert.equal(press(), "collect");
  assert.equal(hero.inv["dried"], 2);
});
