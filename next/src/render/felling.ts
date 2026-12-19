// Felling animation (WORLD-2): the tree that just left the baked layer
// topples about its foot, then fades. Dynamic items in painter order, so a
// tree in front of it still covers it.
import type { DynamicItem } from "./dynamic-items.ts";
import type { Fall } from "./grove-layer.ts";
import { FALL_S } from "./grove-layer.ts";
import type { IsoView } from "./iso.ts";
import { TW } from "./iso.ts";
import type { Ctx } from "./paint.ts";
import { j2 } from "./paint.ts";
import type { ViewportRect } from "./terrain.ts";
import { TREE_SPOTS, drawTreeSpot, tileCentre } from "./terrain.ts";

const NONE: DynamicItem[] = [];
const TOPPLE_SHARE = 0.7; // part of the fall spent tipping over
const FADE_FROM = 0.75;
const LAY_ANGLE = 1.45; // rad, nearly flat

// The lean of a falling tree at age 0..1: slow at first, then it drops.
export function fallAngle(age: number, dir: number): number {
  const p = Math.max(0, Math.min(1, age / TOPPLE_SHARE));
  return dir * p * p * LAY_ANGLE;
}

export function fallAlpha(age: number): number {
  return age <= FADE_FROM ? 1 : Math.max(0, 1 - (age - FADE_FROM) / (1 - FADE_FROM));
}

export function fallItems(
  falls: readonly Fall[], x: Ctx, v: IsoView, rows: string[], now: number, vp: ViewportRect,
): DynamicItem[] {
  if (!falls.length) return NONE;
  const s = v.tw / TW;
  const out: DynamicItem[] = [];
  for (const f of falls) {
    const age = (now - f.start) / FALL_S;
    if (age < 0 || age >= 1) continue;
    const { mx, my, u } = tileCentre(v, rows, f.i, f.j);
    if (mx + 30 * s < vp.x || mx - 30 * s > vp.x + vp.width ||
        my + 12 * s < vp.y || my - 40 * s > vp.y + vp.height) continue;
    const [dx, dy] = TREE_SPOTS[f.n] as [number, number, number];
    const cx = mx + dx * u;
    const by = my + dy * u;
    const dir = j2(f.i, f.j, f.n + 57) > 0.5 ? 1 : -1;
    out.push({
      band: f.i + f.j,
      rect: { x: cx - 26 * s, y: by - 34 * s, width: 52 * s, height: 44 * s },
      draw: () => {
        x.save();
        x.globalAlpha = fallAlpha(age);
        x.translate(cx, by);
        x.rotate(fallAngle(age, dir));
        x.translate(-cx, -by);
        drawTreeSpot(x, f.i, f.j, f.n, mx, my, u, now);
        x.restore();
      },
    });
  }
  return out.length ? out : NONE;
}

// The frame's dynamic items with the falling trees merged in, painter order.
export function withFalls(
  items: DynamicItem[], falls: readonly Fall[], x: Ctx, v: IsoView, rows: string[], now: number, vp: ViewportRect,
): DynamicItem[] {
  const fell = fallItems(falls, x, v, rows, now, vp);
  if (fell === NONE) return items;
  return [...items, ...fell].sort((a, b) => a.band - b.band);
}
