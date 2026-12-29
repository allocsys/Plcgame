import assert from "node:assert/strict";
import { test } from "node:test";
import { applyCommand } from "../../src/sim/apply-command.ts";
import type { SimEvent } from "../../src/sim/events.ts";
import { placeReason } from "../../src/sim/place.ts";
import { step } from "../../src/sim/step.ts";
import { createIslandState } from "../helpers/island-state.ts";

function setup() {
  const state = createIslandState(7);
  state.actors[0]!.decideStep = Number.MAX_SAFE_INTEGER; // host held for the fixture
  const hero = state.actors[0]!;
  hero.inv = { stones: 4 };
  hero.stacks = [];
  const around = [[1, 0], [0, 1], [-1, 0], [0, -1], [1, 1]]
    .map(([i, j]) => ({ x: Math.floor(hero.x) + i! + 0.5, y: Math.floor(hero.y) + j! + 0.5 }));
  const spot = around.find((s) => !placeReason(state, hero, "firepit", s.x, s.y))!;
  return { state, hero, spot };
}

test("a placed build lands on the chosen tile, not under the builder", () => {
  const { state, hero, spot } = setup();
  const events: SimEvent[] = [];
  applyCommand(state, { kind: "place", actor: hero.id, recipe: "firepit", x: spot.x, y: spot.y }, events);
  assert.equal(hero.action?.actionId, "firepit");
  for (let i = 0; i < 2000 && hero.action; i++) step(state, []);
  const pit = state.entities.find((e) => e.kind === "firepit");
  assert.deepEqual([pit?.x, pit?.y], [spot.x, spot.y]);
  assert.equal(hero.inv["stones"], undefined);
});

test("placement is refused out of reach, on a taken tile and without materials", () => {
  const { state, hero, spot } = setup();
  assert.match(placeReason(state, hero, "firepit", hero.x + 9, hero.y) ?? "", /Too far/);
  state.entities.push({ ...state.entities[0]!, id: 9999, kind: "campfire", x: spot.x, y: spot.y });
  assert.match(placeReason(state, hero, "firepit", spot.x, spot.y) ?? "", /already built/);
  hero.inv = {};
  assert.match(placeReason(state, hero, "firepit", spot.x, spot.y) ?? "", /more stones/);
});

test("a placed campfire burns on the chosen tile", () => {
  const { state, hero, spot } = setup();
  hero.inv = { wood: 20 };
  assert.equal(placeReason(state, hero, "campfire", spot.x, spot.y), null);
  // Lighting can fail on a bad roll, so try a few times.
  for (let n = 0; n < 8 && !state.entities.some((e) => e.kind === "campfire" && e.lit); n++) {
    applyCommand(state, { kind: "place", actor: hero.id, recipe: "campfire", x: spot.x, y: spot.y }, []);
    for (let i = 0; i < 2000 && hero.action; i++) step(state, []);
  }
  const fire = state.entities.find((e) => e.kind === "campfire" && e.lit);
  assert.deepEqual([fire?.x, fire?.y], [spot.x, spot.y]);
});
