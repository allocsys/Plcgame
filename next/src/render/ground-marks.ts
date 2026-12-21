// High medieval ground (plan.md 19, HM-3): ploughed strips on the fields
// and cobbles around the well. Display only; the tiles are unchanged.
// Painted into the static cache, so the cache key includes groundKey.

import type { Rect } from "../rules/village-gen.ts";
import type { SimState } from "../sim/state.ts";
import { chapelPlot, homeLayout } from "./houses.ts";
import type { Point } from "./iso.ts";
import { type Ctx, ell, j2, line, poly } from "./paint.ts";

export type Ground = "strip" | "cobble";

const marks = new WeakMap<string[], { era: number; at: Map<string, Ground> }>();

export function markGround(state: SimState): void {
  const rows = state.world.tiles;
  const era = state.parasite.era.index;
  const layout = era >= 1 ? homeLayout(state) : null;
  if (!layout) { marks.delete(rows); return; }
  if (marks.get(rows)?.era === era) return;
  const found = new Map<string, Ground>();
  for (const f of layout.fields) {
    for (let y = f.y; y < f.y + f.h; y++) {
      for (let x = f.x; x < f.x + f.w; x++) if (rows[y]?.[x] === "G") found.set(`${x},${y}`, "strip");
    }
  }
  const { well, dock } = layout;
  for (let dy = -2; dy <= 2; dy++) {
    for (let dx = -2; dx <= 2; dx++) {
      const x = well.x + dx;
      const y = well.y + dy;
      if (Math.hypot(dx, dy) <= 2.5 && rows[y]?.[x] === "S") found.set(`${x},${y}`, "cobble");
    }
  }
  // Renaissance (RN-4): a paved road from the well down to the dock.
  if (era >= 2) {
    const built = [...layout.houses, ...layout.fields, chapelPlot(rows, layout)];
    for (const key of route(rows, well, dock, built)) found.set(key, "cobble");
  }
  marks.set(rows, { era, at: found });
}

// Shortest walk over grass and sand, around anything built.
function route(
  rows: string[], from: { x: number; y: number }, to: { x: number; y: number },
  built: readonly (Rect | null)[],
): string[] {
  const open = (x: number, y: number): boolean => {
    const code = rows[y]?.[x];
    return (code === "G" || code === "S" || code === "F") &&
      !built.some((r) => r && x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h);
  };
  const came = new Map<string, string>([[`${from.x},${from.y}`, ""]]);
  const queue: [number, number][] = [[from.x, from.y]];
  for (let n = 0; n < queue.length; n++) {
    const [x, y] = queue[n]!;
    if (x === to.x && y === to.y) break;
    for (const [a, b] of [[x - 1, y], [x, y - 1], [x + 1, y], [x, y + 1]] as [number, number][]) {
      if (came.has(`${a},${b}`) || !open(a, b)) continue;
      came.set(`${a},${b}`, `${x},${y}`);
      queue.push([a, b]);
    }
  }
  const path: string[] = [];
  for (let at = came.get(`${to.x},${to.y}`) === undefined ? "" : `${to.x},${to.y}`; at; at = came.get(at)!) path.push(at);
  // Trees are walked through but never paved over.
  return path.filter((key) => {
    const [x, y] = key.split(",").map(Number) as [number, number];
    return rows[y]?.[x] !== "F";
  });
}

export function groundKey(rows: string[]): string {
  const found = marks.get(rows);
  return found ? `tilled${found.era}` : "";
}

export function groundAt(rows: string[], i: number, j: number): Ground | undefined {
  return marks.get(rows)?.at.get(`${i},${j}`);
}

// d is the tile's top face (diamond order), u the sprite unit. True when
// the tile was painted over.
export function paintGround(
  x: Ctx, rows: string[], i: number, j: number, d: readonly Point[], u: number,
): boolean {
  const mark = groundAt(rows, i, j);
  if (!mark) return false;
  const [a, b, c, e] = d as [Point, Point, Point, Point];
  const mix = (p: Point, q: Point, f: number): Point =>
    ({ x: p.x + (q.x - p.x) * f, y: p.y + (q.y - p.y) * f });
  if (mark === "strip") {
    // Long strips run along i; every other row lies in a second crop.
    poly(x, [a, b, c, e], j % 2 ? "#8b6a3e" : "#a89248");
    for (const f of [0.2, 0.5, 0.8]) {
      line(x, mix(a, e, f), mix(b, c, f), j % 2 ? "#6a4e2c" : "#c9b463", 1.2 * u);
    }
    line(x, a, b, "#5f8a45", 1.4 * u); // the grass balk between strips
    return true;
  }
  poly(x, [a, b, c, e], "#8d877b");
  for (let row = 0; row < 3; row++) {
    for (let col = 0; col < 3; col++) {
      const across = (col + 0.5 + (row % 2) * 0.15) / 3;
      const p = mix(mix(a, b, across), mix(e, c, across), (row + 0.5) / 3);
      const tone = j2(i, j, row * 3 + col);
      ell(x, p.x, p.y, 3.6 * u, 1.8 * u, tone > 0.66 ? "#b4ada0" : tone > 0.33 ? "#a29b8e" : "#99938a");
    }
  }
  return true;
}
