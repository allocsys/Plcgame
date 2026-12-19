// WORLD-3: berry bushes thin out as they are picked and fill again as they
// regrow. Same grove model as the trees, read off the forage stock.
import assert from "node:assert/strict";
import { test } from "node:test";
import { STOCKS, takeStock } from "../../src/rules/entities.ts";
import { BERRY_COUNT, TreeState, berriesLeft } from "../../src/render/grove.ts";
import { GroveLayer } from "../../src/render/grove-layer.ts";
import { createState } from "../../src/sim/state.ts";
import type { SimState } from "../../src/sim/state.ts";

function bushes(state: SimState) {
  return state.entities.filter((e) => e.kind === "bush" && e.stocks.forage);
}

function pickClean(state: SimState, entity: ReturnType<typeof bushes>[number]): void {
  const stock = entity.stocks.forage;
  if (!stock) throw new Error("no forage stock");
  for (let n = 0; n < STOCKS.forage!.cap; n++) takeStock(stock, "forage", state.step);
}

test("berriesLeft: none under one unit, at least one otherwise, full at full stock", () => {
  const cap = STOCKS.forage!.cap;
  assert.equal(berriesLeft(0), 0);
  assert.equal(berriesLeft(0.9), 0);
  assert.equal(berriesLeft(1), Math.ceil(BERRY_COUNT / cap));
  assert.ok(berriesLeft(1) >= 1);
  assert.ok(berriesLeft(2) > berriesLeft(1));
  assert.equal(berriesLeft(cap), BERRY_COUNT);
});

test("grove: a picked-clean bush shows no berries and grows them back", () => {
  const state = createState(7);
  const grove = new TreeState();
  assert.deepEqual(grove.refresh(state), [], "a fresh island is full");
  const bush = bushes(state)[0];
  assert.ok(bush, "the island has berry bushes");
  const i = Math.floor(bush.x);
  const j = Math.floor(bush.y);
  pickClean(state, bush);
  const changes = grove.refresh(state);
  assert.equal(changes.length, 1);
  assert.equal(changes[0]!.kind, "bush");
  assert.equal(changes[0]!.i, i);
  assert.equal(changes[0]!.j, j);
  assert.equal(changes[0]!.from, BERRY_COUNT);
  assert.equal(changes[0]!.to, 0);
  assert.equal(grove.lookup(i, j), 0, "the cache paints a bare bush there");
  assert.deepEqual(grove.refresh(state), [], "a second look sees no change");
  state.step += 1_000_000;
  const back = grove.refresh(state);
  assert.equal(back.length, 1);
  assert.equal(back[0]!.to, BERRY_COUNT);
  assert.equal(grove.lookup(i, j), undefined, "full again: painted as always");
});

test("grove: one pick thins the berries without clearing them", () => {
  const state = createState(7);
  const grove = new TreeState();
  grove.refresh(state);
  const bush = bushes(state)[0]!;
  takeStock(bush.stocks.forage!, "forage", state.step);
  const changes = grove.refresh(state);
  assert.equal(changes.length, 1);
  assert.ok(changes[0]!.to > 0 && changes[0]!.to < BERRY_COUNT);
});

test("grove layer: a picked bush asks for a repaint but nothing topples", () => {
  const state = createState(7);
  const layer = new GroveLayer();
  layer.poll(state, 0);
  pickClean(state, bushes(state)[0]!);
  const changes = layer.poll(state, 1);
  assert.equal(changes.length, 1);
  assert.equal(changes[0]!.kind, "bush");
  assert.equal(layer.falls.length, 0, "berries do not fall like trees");
});
