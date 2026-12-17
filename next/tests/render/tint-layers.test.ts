// Sky-tinted scene and band copies (S1-T9, #245): built once per
// tint bucket, reused, warmed a few per call, and falling back to the
// untinted canvas when offscreen canvases are unavailable.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { Band, BandCache, MakeCanvas } from "../../src/render/static-cache.ts";
import { TintLayers } from "../../src/render/tint-layers.ts";

interface FakeCtx {
  calls: string[];
  fillStyle: string;
  globalCompositeOperation: string;
  drawImage: (...args: unknown[]) => void;
  fillRect: (...args: unknown[]) => void;
}

function fakeCanvas(width: number, height: number, hasContext = true): HTMLCanvasElement {
  const ctx: FakeCtx = {
    calls: [],
    fillStyle: "",
    globalCompositeOperation: "source-over",
    drawImage() {
      ctx.calls.push("drawImage");
    },
    fillRect() {
      ctx.calls.push(`fillRect:${ctx.fillStyle}:${ctx.globalCompositeOperation}`);
    },
  };
  return {
    width,
    height,
    ctx,
    getContext: () => (hasContext ? ctx : null),
  } as unknown as HTMLCanvasElement;
}

function ctxOf(canvas: HTMLCanvasElement): FakeCtx {
  return (canvas as unknown as { ctx: FakeCtx }).ctx;
}

function setup(bandCount = 5, hasContext = true) {
  let made = 0;
  const make: MakeCanvas = (w, h) => {
    made++;
    return fakeCanvas(w, h, hasContext);
  };
  const bands: Band[] = [];
  for (let i = 0; i < bandCount; i++) {
    bands.push({
      canvas: fakeCanvas(20, 10), x0: 0, y0: 0, x1: 20, y1: 10, water: [], tall: [],
    });
  }
  const cache: BandCache = { key: "k1", scale: 1, bands, scene: fakeCanvas(100, 50) };
  return { make, cache, made: () => made };
}

test("no tint returns the untinted canvases and makes nothing", () => {
  const { make, cache, made } = setup();
  const layers = new TintLayers();
  assert.equal(layers.sceneWith(make, cache, null), cache.scene);
  assert.equal(layers.band(make, 0, cache.bands[0] as Band, null), (cache.bands[0] as Band).canvas);
  assert.equal(layers.warm(make, cache, null, 3), true);
  assert.equal(made(), 0);
});

test("the tinted scene is built once per tint and scene key", () => {
  const { make, cache, made } = setup();
  const layers = new TintLayers();
  const first = layers.sceneWith(make, cache, "rgba(0,0,40,0.3)");
  assert.notEqual(first, cache.scene);
  assert.equal(first.width, 100);
  assert.equal(first.height, 50);
  assert.ok(ctxOf(first).calls.includes("fillRect:rgba(0,0,40,0.3):source-over"));
  assert.equal(layers.sceneWith(make, cache, "rgba(0,0,40,0.3)"), first);
  assert.equal(made(), 1);
  const next = layers.sceneWith(make, cache, "rgba(40,0,0,0.3)");
  assert.notEqual(next, first);
  assert.equal(made(), 2);
});

test("a new scene key rebuilds the scene and drops the old tinted bands", () => {
  const { make, cache } = setup();
  const layers = new TintLayers();
  const tint = "rgba(0,0,40,0.3)";
  layers.sceneWith(make, cache, tint);
  const oldBand = layers.band(make, 0, cache.bands[0] as Band, tint);
  assert.equal(layers.bands.size, 1);
  const rebuilt: BandCache = { ...cache, key: "k2", scene: fakeCanvas(100, 50) };
  layers.sceneWith(make, rebuilt, tint);
  assert.equal(layers.bands.size, 0);
  const newBand = layers.band(make, 0, rebuilt.bands[0] as Band, tint);
  assert.notEqual(newBand, oldBand);
});

test("a tinted band is cached per index and tinted only where it has pixels", () => {
  const { make, cache, made } = setup();
  const layers = new TintLayers();
  const tint = "rgba(0,0,40,0.3)";
  const a = layers.band(make, 2, cache.bands[2] as Band, tint);
  assert.equal(layers.band(make, 2, cache.bands[2] as Band, tint), a);
  assert.equal(made(), 1);
  assert.ok(ctxOf(a).calls.includes("fillRect:rgba(0,0,40,0.3):source-atop"));
  const b = layers.band(make, 3, cache.bands[3] as Band, tint);
  assert.notEqual(b, a);
});

test("warm builds the scene first, then up to n bands per call", () => {
  const { make, cache } = setup(5);
  const layers = new TintLayers();
  const tint = "rgba(0,0,40,0.3)";
  assert.equal(layers.warm(make, cache, tint, 2), false);
  assert.equal(layers.bands.size, 0);
  assert.equal(layers.warm(make, cache, tint, 2), false);
  assert.equal(layers.bands.size, 2);
  assert.equal(layers.warm(make, cache, tint, 2), false);
  assert.equal(layers.bands.size, 4);
  assert.equal(layers.warm(make, cache, tint, 2), true);
  assert.equal(layers.bands.size, 5);
  assert.equal(layers.warm(make, cache, tint, 2), true);
});

test("a tint change restarts the warm from the scene", () => {
  const { make, cache } = setup(3);
  const layers = new TintLayers();
  layers.warm(make, cache, "rgba(0,0,40,0.3)", 10);
  layers.warm(make, cache, "rgba(0,0,40,0.3)", 10);
  assert.equal(layers.bands.size, 3);
  assert.equal(layers.warm(make, cache, "rgba(40,0,0,0.3)", 10), false);
  assert.equal(layers.bands.size, 0);
});

test("without offscreen contexts everything falls back to the untinted canvases", () => {
  const { make, cache } = setup(2, false);
  const layers = new TintLayers();
  const tint = "rgba(0,0,40,0.3)";
  assert.equal(layers.sceneWith(make, cache, tint), cache.scene);
  assert.equal(layers.band(make, 0, cache.bands[0] as Band, tint), (cache.bands[0] as Band).canvas);
  assert.equal(layers.warm(make, cache, tint, 2), true);
});
