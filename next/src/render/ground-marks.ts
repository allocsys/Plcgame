// Village ground (plan.md 19): a worn dirt path from the well to the
// dock and the house doors in every era, ploughed strips and well
// cobbles from the high medieval era, a paved road in the
// Renaissance. Display only; painted into the static cache, so the
// cache key includes groundKey.

import type { Rect } from "../rules/village-gen.ts";
import type { SimState } from "../sim/state.ts";
import { chapelPlot, homeLayout } from "./houses.ts";
import type { Point } from "./iso.ts";
import { type Ctx, ell, j2, line, poly } from "./paint.ts";

export type Ground = "strip" | "cobble" | "worn";

const marks = new WeakMap<string[], { era: number; at: Map<string, Ground> }>();

export function markGround(state: SimState): void {
  const rows = state.world.tiles;
  const era = state.parasite.era.index;
  const layout = homeLayout(state);
  if (!layout) { marks.delete(rows); return; }
  if (marks.get(rows)?.era === era) return;
  const found = new Map<string, Ground>();
  // Worn path: feet beat the grass down well -> dock and well -> each
  // house door long before anyone paves it (era 2 cobbles the road,
  // the door spurs stay worn dirt).
  const built = [...layout.houses, ...layout.fields,
    era >= 1 ? chapelPlot(rows, layout) : null];
  for (const key of route(rows, layout.well, layout.dock, built)) {
    found.set(key, era >= 2 ? "cobble" : "worn");
  }
  for (const house of layout.houses) {
    const door = { x: house.x + house.w, y: house.y + house.h - 1 };
    for (const key of route(rows, layout.well, door, built)) {
      if (!found.has(key)) found.set(key, "worn");
    }
  }
  if (era < 1) { marks.set(rows, { era, at: found }); return; }
  for (const f of layout.fields) {
    for (let y = f.y; y < f.y + f.h; y++) {
      for (let x = f.x; x < f.x + f.w; x++) if (rows[y]?.[x] === "G") found.set(`${x},${y}`, "strip");
    }
  }
  const { well } = layout;
  for (let dy = -2; dy <= 2; dy++) {
    for (let dx = -2; dx <= 2; dx++) {
      const x = well.x + dx;
      const y = well.y + dy;
      if (Math.hypot(dx, dy) <= 2.5 && rows[y]?.[x] === "S") found.set(`${x},${y}`, "cobble");
    }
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
  const centre = mix(a, c, 0.5);
  if (mark === "worn") {
    // Beaten dirt: a pale worn diamond, darker twin ruts running
    // toward whichever neighbours the path continues to, scuffed
    // speckles, and grass creeping back at the untrampled corners.
    poly(x, [a, b, c, e], rows[j]?.[i] === "S" ? "#c2a26e" : "#9a8256");
    const inner = [a, b, c, e].map((pt) => mix(centre, pt, 0.72));
    poly(x, inner, "#b39868");
    const edges: [number, number, Point][] = [
      [0, -1, mix(a, e, 0.5)], [1, 0, mix(a, b, 0.5)],
      [0, 1, mix(b, c, 0.5)], [-1, 0, mix(e, c, 0.5)],
    ];
    let linked = false;
    for (const [di, dj, mid] of edges) {
      const next = groundAt(rows, i + di, j + dj);
      if (next !== "worn" && next !== "cobble") continue;
      linked = true;
      const side = { x: (mid.y - centre.y) * 0.32, y: -(mid.x - centre.x) * 0.32 };
      for (const f of [-1, 1]) {
        line(x,
          { x: centre.x + side.x * f, y: centre.y + side.y * f },
          { x: mid.x + side.x * f, y: mid.y + side.y * f },
          "rgba(96,74,44,.55)", 1.1 * u);
      }
    }
    if (!linked) ell(x, centre.x, centre.y, 6 * u, 3 * u, "rgba(96,74,44,.35)");
    for (let n = 0; n < 2; n++) {
      ell(x, centre.x + (j2(i, j, n + 61) - 0.5) * 18 * u,
        centre.y + (j2(i, j, n + 67) - 0.5) * 7 * u, 1.2 * u, 0.6 * u,
        n % 2 ? "rgba(70,54,32,.4)" : "rgba(225,205,160,.45)");
    }
    ell(x, a.x + 3 * u, a.y + 2 * u, 3.4 * u, 1.4 * u, "rgba(90,140,70,.5)");
    ell(x, c.x - 3 * u, c.y - 2 * u, 3.4 * u, 1.4 * u, "rgba(70,115,58,.5)");
    return true;
  }
  if (mark === "strip") {
    // Long strips run along i; every other row lies in a second crop.
    // Furrows catch the NW sun on one side, shade on the other.
    poly(x, [a, b, c, e], j % 2 ? "#8b6a3e" : "#a89248");
    for (const f of [0.2, 0.5, 0.8]) {
      line(x, mix(a, e, f), mix(b, c, f), j % 2 ? "#6a4e2c" : "#c9b463", 1.2 * u);
      line(x, mix(a, e, f + 0.07), mix(b, c, f + 0.07), "rgba(255,240,190,.28)", 0.8 * u);
    }
    line(x, a, b, "#5f8a45", 1.4 * u); // the grass balk between strips
    return true;
  }
  // Cobbles worn smooth in the middle of the road: pale polished
  // centres, moss in the joints at the edges, sun on the NW stones.
  poly(x, [a, b, c, e], "#7e786c");
  for (let row = 0; row < 3; row++) {
    for (let col = 0; col < 3; col++) {
      const across = (col + 0.5 + (row % 2) * 0.15) / 3;
      const p = mix(mix(a, b, across), mix(e, c, across), (row + 0.5) / 3);
      const tone = j2(i, j, row * 3 + col);
      ell(x, p.x, p.y, 3.6 * u, 1.8 * u, tone > 0.66 ? "#b4ada0" : tone > 0.33 ? "#a29b8e" : "#99938a");
      if (row === 0) ell(x, p.x - 0.8 * u, p.y - 0.5 * u, 1.7 * u, 0.8 * u, "rgba(255,246,220,.35)");
    }
  }
  ell(x, centre.x, centre.y, 7 * u, 3.2 * u, "rgba(235,228,210,.18)");
  ell(x, e.x + 2.4 * u, e.y + 1.4 * u, 2.6 * u, 1.1 * u, "rgba(90,130,70,.45)");
  ell(x, b.x - 2.4 * u, b.y - 1.4 * u, 2.6 * u, 1.1 * u, "rgba(90,130,70,.4)");
  return true;
}
