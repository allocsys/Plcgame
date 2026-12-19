// The grove (WORLD-2): a forest tile paints two or three trees, and the
// chop stock on its tree entity decides how many are still standing. Full
// stock, all of them; the last unit taken, none (stumps); regrowth brings
// them back one by one. Derived from sim state, never stored, so a loaded
// game and a live one agree. No DOM, no canvas.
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

export interface TreeChange {
  i: number;
  j: number;
  from: number;
  to: number;
}

export class TreeState {
  private shown = new Map<number, number>();
  private width = 0;

  // What the cache is painted with: only tiles that are not full.
  readonly lookup: Grove = (i, j) => this.shown.get(j * this.width + i);

  // Bring the shown counts up to the sim's; the tiles that changed.
  refresh(state: SimState): TreeChange[] {
    const width = state.world.width;
    if (width !== this.width) {
      this.shown.clear();
      this.width = width;
    }
    const out: TreeChange[] = [];
    for (const entity of state.entities) {
      if (entity.kind !== "tree") continue;
      const stock = entity.stocks.chop;
      if (!stock) continue;
      const i = Math.floor(entity.x);
      const j = Math.floor(entity.y);
      const count = treeSpotCount(jitter(i, j));
      const to = treesLeft(stockAvailable(stock, "chop", state.step), count);
      const key = j * width + i;
      const from = this.shown.get(key) ?? count;
      if (to === from) continue;
      if (to === count) this.shown.delete(key);
      else this.shown.set(key, to);
      out.push({ i, j, from, to });
    }
    return out;
  }
}
