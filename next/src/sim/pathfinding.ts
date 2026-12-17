// Grid A* over the tile map with path smoothing (plan.md 6.5, 11.1, 12.4).
//
// A search is plain data held on the actor, so it survives a save/reload and
// can be resumed on the next step when the per-step expansion budget runs
// out. Buffers are flat arrays sized to the grid and reused for the whole
// search; nothing here reads a clock or a random source, and neighbour order
// plus heap tie-breaking are fixed, so the same world and endpoints always
// give the same path. Tile (x, y) occupies [x, x+1) by [y, y+1) in world
// units and its centre is (x + 0.5, y + 0.5).

import { moveCost, passable } from "../rules/terrain.ts";
import type { TileGrid } from "../rules/terrain.ts";

export interface Waypoint {
  x: number;
  y: number;
}

// Resumable A* state. gScore uses -1 for "not reached yet" (real scores are
// >= 0) so the state stays JSON-safe; open is a binary heap of tile indices.
export interface PathSearchState {
  targetX: number;
  targetY: number;
  goalTileX: number;
  goalTileY: number;
  open: number[];
  gScore: number[];
  cameFrom: number[];
  closed: boolean[];
  expansions: number;
}

export type SearchOutcome =
  | { status: "pending"; expansionsUsed: number }
  | { status: "found"; expansionsUsed: number; path: Waypoint[] }
  | { status: "failed"; expansionsUsed: number };

// Fixed neighbour order keeps expansion order deterministic. Diagonals may
// not cut corners: both orthogonal neighbours must be passable too.
const NEIGHBOURS: ReadonlyArray<readonly [number, number]> = [
  [1, 0],
  [1, 1],
  [0, 1],
  [-1, 1],
  [-1, 0],
  [-1, -1],
  [0, -1],
  [1, -1],
];

const SQRT2 = Math.SQRT2;

function heuristic(grid: TileGrid, index: number, goalX: number, goalY: number): number {
  const dx = Math.abs((index % grid.width) - goalX);
  const dy = Math.abs(Math.floor(index / grid.width) - goalY);
  // Octile distance; admissible because the cheapest tile cost is 1.
  return Math.max(dx, dy) + (SQRT2 - 1) * Math.min(dx, dy);
}

// Heap order: lowest f, then lowest h, then lowest tile index.
function comesFirst(grid: TileGrid, search: PathSearchState, a: number, b: number): boolean {
  const ha = heuristic(grid, a, search.goalTileX, search.goalTileY);
  const hb = heuristic(grid, b, search.goalTileX, search.goalTileY);
  const fa = (search.gScore[a] ?? 0) + ha;
  const fb = (search.gScore[b] ?? 0) + hb;
  if (fa !== fb) return fa < fb;
  if (ha !== hb) return ha < hb;
  return a < b;
}

function heapPush(grid: TileGrid, search: PathSearchState, index: number): void {
  const open = search.open;
  open.push(index);
  let child = open.length - 1;
  while (child > 0) {
    const parent = Math.floor((child - 1) / 2);
    const childIndex = open[child] as number;
    const parentIndex = open[parent] as number;
    if (!comesFirst(grid, search, childIndex, parentIndex)) break;
    open[child] = parentIndex;
    open[parent] = childIndex;
    child = parent;
  }
}

function heapPop(grid: TileGrid, search: PathSearchState): number {
  const open = search.open;
  const top = open[0] as number;
  const last = open.pop() as number;
  if (open.length > 0) {
    open[0] = last;
    let parent = 0;
    for (;;) {
      const left = parent * 2 + 1;
      const right = left + 1;
      let smallest = parent;
      if (left < open.length && comesFirst(grid, search, open[left] as number, open[smallest] as number)) {
        smallest = left;
      }
      if (right < open.length && comesFirst(grid, search, open[right] as number, open[smallest] as number)) {
        smallest = right;
      }
      if (smallest === parent) break;
      const tmp = open[parent] as number;
      open[parent] = open[smallest] as number;
      open[smallest] = tmp;
      parent = smallest;
    }
  }
  return top;
}

// Start a search from a world position to a world target. The caller checks
// the target tile is passable; the start tile is allowed even if impassable
// so an actor standing in a bad spot can walk out.
export function createPathSearch(
  grid: TileGrid,
  fromX: number,
  fromY: number,
  targetX: number,
  targetY: number,
): PathSearchState {
  const size = grid.width * grid.height;
  const search: PathSearchState = {
    targetX,
    targetY,
    goalTileX: Math.floor(targetX),
    goalTileY: Math.floor(targetY),
    open: [],
    gScore: new Array<number>(size).fill(-1),
    cameFrom: new Array<number>(size).fill(-1),
    closed: new Array<boolean>(size).fill(false),
    expansions: 0,
  };
  const startX = Math.min(grid.width - 1, Math.max(0, Math.floor(fromX)));
  const startY = Math.min(grid.height - 1, Math.max(0, Math.floor(fromY)));
  const start = startY * grid.width + startX;
  search.gScore[start] = 0;
  heapPush(grid, search, start);
  return search;
}

// Run the search for at most `budget` node expansions. Returns pending when
// the budget ran out with work left; call again next step to continue.
export function advancePathSearch(
  grid: TileGrid,
  search: PathSearchState,
  fromX: number,
  fromY: number,
  budget: number,
): SearchOutcome {
  const goal = search.goalTileY * grid.width + search.goalTileX;
  let used = 0;
  while (search.open.length > 0) {
    if (used >= budget) return { status: "pending", expansionsUsed: used };
    const current = heapPop(grid, search);
    if (search.closed[current]) continue; // stale heap entry, not an expansion
    search.closed[current] = true;
    search.expansions += 1;
    used += 1;
    if (current === goal) {
      return { status: "found", expansionsUsed: used, path: buildPath(grid, search, fromX, fromY) };
    }
    const cx = current % grid.width;
    const cy = Math.floor(current / grid.width);
    const g = search.gScore[current] ?? 0;
    for (const [dx, dy] of NEIGHBOURS) {
      const nx = cx + dx;
      const ny = cy + dy;
      if (!passable(grid, nx, ny)) continue;
      if (dx !== 0 && dy !== 0 && (!passable(grid, cx + dx, cy) || !passable(grid, cx, cy + dy))) {
        continue;
      }
      const next = ny * grid.width + nx;
      if (search.closed[next]) continue;
      const stepCost = moveCost(grid, nx, ny) * (dx !== 0 && dy !== 0 ? SQRT2 : 1);
      const tentative = g + stepCost;
      const known = search.gScore[next] ?? -1;
      if (known === -1 || tentative < known - 1e-12) {
        search.gScore[next] = tentative;
        search.cameFrom[next] = current;
        heapPush(grid, search, next);
      }
    }
  }
  return { status: "failed", expansionsUsed: used };
}

// Tile centres from just after the start tile to the goal tile, ending at
// the exact target point, then string-pulled.
function buildPath(grid: TileGrid, search: PathSearchState, fromX: number, fromY: number): Waypoint[] {
  const tiles: number[] = [];
  let node = search.goalTileY * grid.width + search.goalTileX;
  while (node !== -1 && (search.cameFrom[node] ?? -1) !== -1) {
    tiles.push(node);
    node = search.cameFrom[node] as number;
  }
  tiles.reverse();
  const points: Waypoint[] = [{ x: fromX, y: fromY }];
  for (const tile of tiles) {
    points.push({ x: (tile % grid.width) + 0.5, y: Math.floor(tile / grid.width) + 0.5 });
  }
  points.push({ x: search.targetX, y: search.targetY });
  return smoothPath(grid, points);
}

// String-pulling: from each anchor, jump to the farthest point still in
// line of sight. A shortcut may not enter ground slower than the slowest
// tile on the stretch it replaces, so smoothing never undoes the A* choice
// to route around swamp or hills. The first point (the actor) is not part
// of the result.
export function smoothPath(grid: TileGrid, points: Waypoint[]): Waypoint[] {
  if (points.length <= 1) return [];
  const costs = points.map((point) => {
    const cost = moveCost(grid, Math.floor(point.x), Math.floor(point.y));
    return Number.isFinite(cost) ? cost : 1;
  });
  const result: Waypoint[] = [];
  let anchor = 0;
  while (anchor < points.length - 1) {
    let farthest = anchor + 1;
    for (let i = points.length - 1; i > anchor + 1; i--) {
      let maxCost = 1;
      for (let j = anchor; j <= i; j++) maxCost = Math.max(maxCost, costs[j] ?? 1);
      const a = points[anchor] as Waypoint;
      const b = points[i] as Waypoint;
      if (hasLineOfSight(grid, a.x, a.y, b.x, b.y, maxCost)) {
        farthest = i;
        break;
      }
    }
    result.push(points[farthest] as Waypoint);
    anchor = farthest;
  }
  return result;
}

// Exact grid traversal (Amanatides and Woo): every tile the segment passes
// through must be passable. Crossing exactly through a corner also requires
// both side tiles, so a smoothed path never clips an impassable corner. The
// start tile is exempt: the actor is already standing there.
export function hasLineOfSight(
  grid: TileGrid,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  maxCost: number = Number.POSITIVE_INFINITY,
): boolean {
  const clear = (x: number, y: number): boolean =>
    passable(grid, x, y) && moveCost(grid, x, y) <= maxCost;
  let tileX = Math.floor(x0);
  let tileY = Math.floor(y0);
  const endX = Math.floor(x1);
  const endY = Math.floor(y1);
  if (!clear(endX, endY)) return false;
  const dx = x1 - x0;
  const dy = y1 - y0;
  const stepX = dx > 0 ? 1 : -1;
  const stepY = dy > 0 ? 1 : -1;
  const tDeltaX = dx !== 0 ? Math.abs(1 / dx) : Number.POSITIVE_INFINITY;
  const tDeltaY = dy !== 0 ? Math.abs(1 / dy) : Number.POSITIVE_INFINITY;
  let tMaxX = dx > 0 ? (tileX + 1 - x0) / dx : dx < 0 ? (x0 - tileX) / -dx : Number.POSITIVE_INFINITY;
  let tMaxY = dy > 0 ? (tileY + 1 - y0) / dy : dy < 0 ? (y0 - tileY) / -dy : Number.POSITIVE_INFINITY;
  let guard = grid.width + grid.height + 2;
  while ((tileX !== endX || tileY !== endY) && guard > 0) {
    guard -= 1;
    if (tMaxX < tMaxY) {
      tileX += stepX;
      tMaxX += tDeltaX;
      if (!clear(tileX, tileY)) return false;
    } else if (tMaxY < tMaxX) {
      tileY += stepY;
      tMaxY += tDeltaY;
      if (!clear(tileX, tileY)) return false;
    } else {
      // Through a corner: both side tiles and the diagonal tile must pass.
      if (!clear(tileX + stepX, tileY)) return false;
      if (!clear(tileX, tileY + stepY)) return false;
      tileX += stepX;
      tileY += stepY;
      tMaxX += tDeltaX;
      tMaxY += tDeltaY;
      if (!clear(tileX, tileY)) return false;
    }
  }
  return tileX === endX && tileY === endY;
}
