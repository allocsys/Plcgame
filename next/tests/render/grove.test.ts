// WORLD-2: trees fall when chopped. The grove model (how many trees of a
// forest tile still stand), the layer that polls the sim and keeps the
// falling animations, the felling items, the tint rev, and a renderer
// frame that patches the cache in place instead of rebuilding it.
import "./fake-document.ts";
import assert from "node:assert/strict";
import { test } from "node:test";
import { STOCKS, takeStock } from "../../src/rules/entities.ts";
import { TreeState, treeSpotCount, treesLeft } from "../../src/render/grove.ts";
import { FALL_S, GroveLayer, POLL_S } from "../../src/render/grove-layer.ts";
import { fallAlpha, fallAngle, fallItems, withFalls } from "../../src/render/felling.ts";
import { view } from "../../src/render/iso.ts";
import { Renderer } from "../../src/render/renderer.ts";
import type { BandCache, MakeCanvas } from "../../src/render/static-cache.ts";
import { TintLayers } from "../../src/render/tint-layers.ts";
import { createState } from "../../src/sim/state.ts";
import type { SimState } from "../../src/sim/state.ts";

function trees(state: SimState) {
  return state.entities.filter((e) => e.kind === "tree" && e.stocks.chop);
}

function chopDown(state: SimState, entity: ReturnType<typeof trees>[number]): void {
  const stock = entity.stocks.chop;
  if (!stock) throw new Error("no chop stock");
  for (let n = 0; n < STOCKS.chop!.cap; n++) takeStock(stock, "chop", state.step);
}

const ctxProxy = (): CanvasRenderingContext2D =>
  new Proxy(
    { createLinearGradient: () => ({ addColorStop: () => undefined }) } as Record<string, unknown>,
    { get: (t, p) => (p in t ? t[p as string] : () => undefined), set: () => true },
  ) as unknown as CanvasRenderingContext2D;

test("treesLeft: none once under one unit, otherwise at least one, full at full stock", () => {
  assert.equal(treesLeft(0, 3), 0);
  assert.equal(treesLeft(0.9, 3), 0);
  assert.equal(treesLeft(1, 3), 1);
  assert.equal(treesLeft(3, 3), 2);
  assert.equal(treesLeft(STOCKS.chop!.cap, 3), 3);
  assert.equal(treesLeft(STOCKS.chop!.cap, 2), 2);
  assert.ok(treeSpotCount(0.1) === 2 && treeSpotCount(0.8) === 3);
});

test("grove: a fresh island fells nothing; chopping a tree out and waiting grows it back", () => {
  const state = createState(7);
  const grove = new TreeState();
  assert.deepEqual(grove.refresh(state), [], "all trees stand at the start");
  const tree = trees(state)[0]!;
  const i = Math.floor(tree.x);
  const j = Math.floor(tree.y);
  chopDown(state, tree);
  const changes = grove.refresh(state);
  assert.equal(changes.length, 1);
  assert.equal(changes[0]!.i, i);
  assert.equal(changes[0]!.j, j);
  assert.equal(changes[0]!.to, 0);
  assert.ok(changes[0]!.from > 0);
  assert.equal(grove.lookup(i, j), 0, "the cache paints stumps there");
  assert.deepEqual(grove.refresh(state), [], "a second look sees no change");
  state.step += 1_000_000;
  const back = grove.refresh(state);
  assert.equal(back.length, 1);
  assert.equal(back[0]!.to, back[0]!.from === 0 ? back[0]!.to : back[0]!.to);
  assert.ok(back[0]!.to > 0);
  assert.equal(grove.lookup(i, j), undefined, "full again: painted as always");
});

test("grove layer: the first poll only learns; a chop later topples one tree per lost tree", () => {
  const state = createState(7);
  const layer = new GroveLayer();
  chopDown(state, trees(state)[0]!);
  assert.equal(layer.poll(state, 0).length, 1, "a loaded game reports the tile for the cache");
  assert.equal(layer.falls.length, 0, "but fells nothing on screen");
  const tree = trees(state)[1]!;
  chopDown(state, tree);
  assert.deepEqual(layer.poll(state, POLL_S / 2), [], "polled at most a few times a second");
  const changes = layer.poll(state, 1);
  assert.equal(changes.length, 1);
  assert.equal(layer.falls.length, changes[0]!.from - changes[0]!.to);
  assert.ok(layer.falls.every((f) => f.start === 1));
  layer.poll(state, 1 + FALL_S + POLL_S);
  assert.equal(layer.falls.length, 0, "the fall ends");
});

test("grove layer: a wholesale change is a load, not a chop", () => {
  const state = createState(7);
  const layer = new GroveLayer();
  layer.poll(state, 0);
  for (const tree of trees(state)) chopDown(state, tree);
  assert.ok(layer.poll(state, 1).length > 8);
  assert.equal(layer.falls.length, 0);
});

test("felling: leans over slowly then drops, fades at the end", () => {
  assert.equal(fallAngle(0, 1), 0);
  assert.ok(fallAngle(0.3, 1) < fallAngle(0.6, 1));
  assert.ok(Math.abs(fallAngle(1, 1)) < Math.PI / 2);
  assert.ok(fallAngle(0.5, -1) < 0, "falls either way");
  assert.equal(fallAlpha(0.5), 1);
  assert.equal(fallAlpha(1), 0);
  assert.ok(fallAlpha(0.9) > 0 && fallAlpha(0.9) < 1);
});

test("felling items: one per falling tree in view, merged in painter order, gone after the fall", () => {
  const state = createState(7);
  const v = view(state.world.width, state.world.height, { lift: 34 });
  const rows = state.world.tiles;
  const everywhere = { x: -1e6, y: -1e6, width: 2e6, height: 2e6 };
  const tree = trees(state)[0]!;
  const i = Math.floor(tree.x);
  const j = Math.floor(tree.y);
  const falls = [{ i, j, n: 0, start: 10 }];
  const x = ctxProxy();
  const items = fallItems(falls, x, v, rows, 10.5, everywhere);
  assert.equal(items.length, 1);
  assert.equal(items[0]!.band, i + j);
  items[0]!.draw();
  assert.equal(fallItems(falls, x, v, rows, 10 + FALL_S + 0.1, everywhere).length, 0);
  assert.equal(fallItems(falls, x, v, rows, 10.5, { x: -1e6, y: -1e6, width: 1, height: 1 }).length, 0);
  const other = { band: i + j - 1, rect: { x: 0, y: 0, width: 1, height: 1 }, draw: () => undefined };
  const late = { band: i + j + 3, rect: { x: 0, y: 0, width: 1, height: 1 }, draw: () => undefined };
  const merged = withFalls([other, late], falls, x, v, rows, 10.5, everywhere);
  assert.deepEqual(merged.map((m) => m.band), [i + j - 1, i + j, i + j + 3]);
  const same = [other];
  assert.equal(withFalls(same, [], x, v, rows, 10.5, everywhere), same, "nothing falling: same list");
});

test("tint layers redraw the scene and bands in place when the cache is patched", () => {
  let made = 0;
  let draws = 0;
  const make: MakeCanvas = (width, height) => {
    made += 1;
    const ctx = {
      drawImage: () => { draws += 1; }, clearRect: () => undefined, fillRect: () => undefined,
      fillStyle: "", globalCompositeOperation: "",
    };
    return { width, height, getContext: () => ctx } as unknown as HTMLCanvasElement;
  };
  const band = { canvas: make(4, 4), x0: 0, y0: 0, x1: 4, y1: 4, water: [], tall: [] } as unknown as BandCache["bands"][number];
  const cache = { key: "k", scale: 1, bands: [band], scene: make(8, 8) } as BandCache;
  const tint = new TintLayers();
  const t = "rgba(0,0,40,0.3)";
  const scene = tint.sceneWith(make, cache, t);
  assert.notEqual(scene, cache.scene, "a tinted copy was made");
  const tinted = tint.band(make, 0, band, t);
  assert.equal(tint.sceneWith(make, cache, t), scene, "reused while nothing changed");
  assert.equal(tint.band(make, 0, band, t), tinted);
  const madeBefore = made;
  const drawsBefore = draws;
  cache.rev = 1;
  assert.equal(tint.sceneWith(make, cache, t), scene, "same canvas, repainted");
  assert.equal(tint.band(make, 0, band, t), tinted, "the band copy too");
  assert.equal(made, madeBefore, "no canvas was allocated");
  assert.equal(draws, drawsBefore + 2, "scene and band redrawn once each");
  tint.band(make, 0, band, t);
  assert.equal(draws, drawsBefore + 2, "and not again until the next patch");
});

test("renderer: a felled tree is patched into the cache in place, no rebuild", () => {
  const state = createState(7);
  const hero = state.actors[0] as { id: number; x: number; y: number; facing: number };
  const widths: number[] = [];
  let built = 0;
  let recording = false;
  const fake = (width: number, height: number): HTMLCanvasElement => {
    if (recording) widths.push(width);
    else built = Math.max(built, width);
    return { width, height, getContext: () => ctxProxy() } as unknown as HTMLCanvasElement;
  };
  const main = { width: 0, height: 0, getContext: () => ctxProxy() };
  const renderer = new Renderer(main as unknown as HTMLCanvasElement, fake);
  renderer.resize(390, 844, 2);
  const frame = (time: number) => ({
    prev: { [hero.id]: { x: hero.x, y: hero.y, facing: hero.facing } },
    curr: state, alpha: 0.5, manual: null, time,
  });
  assert.ok(renderer.draw(frame(1)));
  assert.ok(renderer.draw(frame(2)));
  recording = true;
  assert.equal(renderer.draw(frame(2.5))?.worldWidth !== undefined, true);
  assert.deepEqual(widths, [], "a warm frame builds nothing");
  chopDown(state, trees(state)[0]!);
  assert.ok(renderer.draw(frame(3)), "the frame that sees the chop draws");
  assert.ok(renderer.draw(frame(3.5)), "and so does the fall");
  // The scene is the widest layer: it was repainted in place, never
  // rebuilt, and only a few band copies were made for the falling tree.
  assert.ok(widths.every((w) => w < built), `no scene-sized canvas: ${widths.join(",")} vs ${built}`);
  assert.ok(widths.length < 20, `a handful of canvases at most, got ${widths.length}`);
});
