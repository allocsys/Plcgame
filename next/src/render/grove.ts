// The grove (WORLD-2): a forest tile paints two or three trees, and the
// chop stock on its tree entity decides how many are still standing. Full
// stock, all of them; the last unit taken, none (stumps); regrowth brings
// them back one by one. A berry bush (WORLD-3) works the same way on its
// forage stock: the berries on it thin out as it is picked, none when it is
// picked clean. Derived from sim state, never stored, so a loaded game and
// a live one agree. No DOM, no canvas.
import { STOCKS, stockAvailable } from "../rules/entities.ts";
import type { SimState } from "../sim/state.ts";
import { jitter } from "./paint.ts";

// Trees left on tile (i, j), or undefined when all of them stand.
export type Grove = (i: number, j: number) => number | undefined;

// Trees the painter puts on a forest tile of this jitter (terrain.ts).
export function treeSpotCount(jt: number): number {
  return jt < 0.45 ? 2 : 3;
}

// Trees standing for this much chop stock: none once less than one unit
// is left, otherwise at least one, scaling with the stock.
export function treesLeft(available: number, count: number): number {
  if (available < 1) return 0;
  const cap = STOCKS.chop?.cap ?? 6;
  return Math.max(1, Math.min(count, Math.ceil((available * count) / cap)));
}

// Berries the painter puts on a bush (terrain.ts).
export const BERRY_COUNT = 5;

// Berries showing for this much forage stock: none once less than one
// unit is left, otherwise at least one, scaling with the stock.
export function berriesLeft(available: number): number {
  if (available < 1) return 0;
  const cap = STOCKS.forage?.cap ?? 4;
  return Math.max(1, Math.min(BERRY_COUNT, Math.ceil((available * BERRY_COUNT) / cap)));
}

export interface TreeChange {
  i: number;
  j: number;
  from: number;
  to: number;
  // Trees fall; bushes only lose or regain berries.
  kind: "tree" | "bush";
}

export class TreeState {
  private shown = new Map<number, number>();
  private width = 0;

  // What the cache is painted with: only tiles that are not full.
  readonly lookup: Grove = (i, j) => this.shown.get(j * this.width + i);

  // Another map: nothing shown so far applies to it.
  reset(): void {
    this.shown.clear();
  }

  // Bring the shown counts up to the sim's; the tiles that changed.
  refresh(state: SimState): TreeChange[] {
    const width = state.world.width;
    if (width !== this.width) {
      this.shown.clear();
      this.width = width;
    }
    const out: TreeChange[] = [];
    for (const entity of state.entities) {
      const bush = entity.kind === "bush";
      if (entity.kind !== "tree" && !bush) continue;
      const stock = bush ? entity.stocks.forage : entity.stocks.chop;
      if (!stock) continue;
      const i = Math.floor(entity.x);
      const j = Math.floor(entity.y);
      const count = bush ? BERRY_COUNT : treeSpotCount(jitter(i, j));
      const to = bush
        ? berriesLeft(stockAvailable(stock, "forage", state.step))
        : treesLeft(stockAvailable(stock, "chop", state.step), count);
      const key = j * width + i;
      const from = this.shown.get(key) ?? count;
      if (to === from) continue;
      if (to === count) this.shown.delete(key);
      else this.shown.set(key, to);
      out.push({ i, j, from, to, kind: bush ? "bush" : "tree" });
    }
    return out;
  }
}
