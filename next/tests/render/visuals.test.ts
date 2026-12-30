// Visuals pass: one NW sun, cast shadows, warm windows, worn paths,
// grass/water/roof texture -- all baked into the static cache or a
// sprite, so the per-frame cost is unchanged. These tests record
// the painter calls instead of rasterising.
import assert from "node:assert/strict";
import { test } from "node:test";
import { groundAt, markGround, paintGround } from "../../src/render/ground-marks.ts";
import { paintBrickHouse, paintChapel, paintHouse, paintTimberHouse } from "../../src/render/houses.ts";
import { view } from "../../src/render/iso.ts";
import type { Ctx } from "../../src/render/paint.ts";
import { sunShadow, warmWindow, WINDOW_CORE, WINDOW_WARM } from "../../src/render/sunlight.ts";
import { drawTile } from "../../src/render/terrain.ts";
import { createState } from "../../src/sim/state.ts";

interface Call { op: string; args: number[]; fill: string }

function recorder(): { ctx: Ctx; calls: Call[] } {
  const calls: Call[] = [];
  const state = { fillStyle: "", strokeStyle: "", lineWidth: 1 };
  const ctx = new Proxy(state, {
    get: (target, prop) => {
      if (prop in target) return target[prop as keyof typeof target];
      return (...args: number[]) => {
        calls.push({ op: String(prop), args, fill: String(target.fillStyle) });
      };
    },
    set: (target, prop, value) => {
      (target as Record<string, unknown>)[prop as string] = value;
      return true;
    },
  }) as unknown as Ctx;
  return { ctx, calls };
}

const fills = (calls: Call[]): string[] =>
  calls.filter((c) => c.op === "fill").map((c) => c.fill);

test("cast shadows fall south-east of the footprint, soft over core", () => {
  const { ctx, calls } = recorder();
  sunShadow(ctx, 100, 50, 1, 20, 8, 0.3, 10);
  const ellipses = calls.filter((c) => c.op === "ellipse");
  assert.equal(ellipses.length, 2);
  for (const e of ellipses) {
    assert.ok((e.args[0] as number) > 100, "shadow centre east of footprint");
    assert.ok((e.args[1] as number) > 50, "shadow centre south of footprint");
  }
  assert.ok((ellipses[0]?.args[2] as number) > (ellipses[1]?.args[2] as number),
    "outer pool wider than the contact core");
});

test("warm windows glow amber with a pale core", () => {
  const { ctx, calls } = recorder();
  warmWindow(ctx, [{ x: 0, y: 0 }, { x: 4, y: 1 }, { x: 4, y: -5 }, { x: 0, y: -6 }], 1);
  assert.ok(fills(calls).includes(WINDOW_WARM));
  assert.ok(fills(calls).includes(WINDOW_CORE));
});

test("every era of house paints warm windows and a cast shadow", () => {
  for (const paint of [paintHouse, paintTimberHouse, paintBrickHouse, paintChapel]) {
    const { ctx, calls } = recorder();
    paint(ctx, { x: 0, y: 0 }, 1);
    assert.ok(fills(calls).includes(WINDOW_WARM), paint.name);
    const shadow = calls.find((c) => c.op === "ellipse" && c.fill.startsWith("rgba(24,32,18"));
    assert.ok(shadow, `${paint.name} cast shadow`);
    assert.ok((shadow.args[0] as number) > 0, `${paint.name} shadow to the south-east`);
  }
});

test("grass tiles get sunlit blade tips; water gets shallows and glints", () => {
  const rows = ["GGG", "GWW", "SWW"];
  const v = view(3, 3, { lift: 34 });
  const grass = recorder();
  drawTile(grass.ctx, v, rows, 0, 0, 0, "static");
  assert.ok(fills(grass.calls).includes("rgba(190,225,140,.55)"), "sunlit tips");
  assert.ok(fills(grass.calls).includes("rgba(255,240,190,.10)"), "NW tile light");
  assert.ok(fills(grass.calls).includes("rgba(20,36,52,.10)"), "SE tile shade");

  const shore = recorder();
  drawTile(shore.ctx, v, rows, 1, 1, 0, "static");
  assert.ok(fills(shore.calls).includes("rgba(120,190,215,.20)"), "pale shallows");
  assert.ok(fills(shore.calls).includes("rgba(255,240,190,.30)"), "baked sun-glint");

  const deep = recorder();
  drawTile(deep.ctx, v, ["WWW", "WWW", "WWW"], 1, 1, 0, "static");
  assert.ok(fills(deep.calls).includes("rgba(6,26,58,.28)"), "deep centre");
});

test("a worn dirt path reaches the dock before any paving", () => {
  for (let seed = 1; seed <= 12; seed++) {
    const state = createState(seed);
    const rows = state.world.tiles;
    markGround(state);
    let worn = 0;
    for (let j = 0; j < rows.length; j++) {
      for (let i = 0; i < (rows[0] as string).length; i++) {
        if (groundAt(rows, i, j) === "worn") worn++;
      }
    }
    assert.ok(worn >= 10, `seed ${seed}: ${worn} worn tiles`);
    state.parasite.era.index = 2;
    markGround(state);
    let cobble = 0;
    let spurs = 0;
    for (let j = 0; j < rows.length; j++) {
      for (let i = 0; i < (rows[0] as string).length; i++) {
        if (groundAt(rows, i, j) === "cobble") cobble++;
        if (groundAt(rows, i, j) === "worn") spurs++;
      }
    }
    assert.ok(cobble >= 10 && spurs >= 1, `seed ${seed}: paved road, worn spurs`);
  }
});

test("worn ground paints ruts toward its path neighbours", () => {
  const state = createState(7);
  markGround(state);
  const rows = state.world.tiles;
  let at: [number, number] | null = null;
  for (let j = 1; j < rows.length - 1 && !at; j++) {
    for (let i = 1; i < (rows[0] as string).length - 1; i++) {
      if (groundAt(rows, i, j) === "worn" && groundAt(rows, i + 1, j) === "worn") {
        at = [i, j];
        break;
      }
    }
  }
  assert.ok(at, "a worn tile with a worn neighbour exists");
  const { ctx, calls } = recorder();
  const d = [{ x: 0, y: -8 }, { x: 16, y: 0 }, { x: 0, y: 8 }, { x: -16, y: 0 }];
  assert.equal(paintGround(ctx, rows, at[0], at[1], d, 1), true);
  const strokes = calls.filter((c) => c.op === "stroke");
  assert.ok(strokes.length >= 2, "twin ruts stroked");
});
