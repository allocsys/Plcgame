// The living grove (WORLD-2): polls the sim a few times a second for trees
// that fell or grew back, patches the static cache for them and keeps the
// short falling animations. Render-side only: nothing here is saved or
// hashed, so replays and saves are untouched.
import type { SimState } from "../sim/state.ts";
import { TreeState } from "./grove.ts";
import type { TreeChange } from "./grove.ts";
import type { IsoView } from "./iso.ts";
import { patchTiles } from "./patch-cache.ts";
import type { BandCache } from "./static-cache.ts";

export const POLL_S = 0.3;
export const FALL_S = 1.1;
// More changes than this at once is a load or a new game, not a chop.
const MAX_FALLS = 8;

export interface Fall {
  i: number;
  j: number;
  // Which tree of the tile (terrain.ts TREE_SPOTS).
  n: number;
  start: number;
}

export class GroveLayer {
  readonly trees = new TreeState();
  falls: Fall[] = [];
  private last = Number.NEGATIVE_INFINITY;
  private primed = false;
  private map: string[] | null = null;

  // The tiles whose tree or berry count changed since the last poll. The first
  // poll only learns the state: a loaded game fells nothing on screen.
  poll(state: SimState, now: number): TreeChange[] {
    if (this.map !== state.world.tiles) { // the barge changed maps: learn it afresh
      this.map = state.world.tiles;
      this.trees.reset();
      this.falls = [];
      this.primed = false;
    }
    if (this.primed && Math.abs(now - this.last) < POLL_S) return [];
    this.last = now;
    const changes = this.trees.refresh(state);
    if (this.primed && changes.length <= MAX_FALLS) {
      for (const c of changes) {
        if (c.kind !== "tree") continue;
        for (let n = c.to; n < c.from; n++) this.falls.push({ i: c.i, j: c.j, n, start: now });
      }
    }
    this.primed = true;
    if (this.falls.length) {
      this.falls = this.falls.filter((f) => now - f.start >= 0 && now - f.start < FALL_S);
    }
    return changes;
  }

  // Repaint the changed tiles in the cache; false when that is not
  // possible and the cache must be rebuilt.
  patch(cache: BandCache, v: IsoView, rows: string[], changes: readonly TreeChange[]): boolean {
    try {
      patchTiles(cache, v, rows, changes, this.trees.lookup);
      return true;
    } catch {
      return false;
    }
  }
}
