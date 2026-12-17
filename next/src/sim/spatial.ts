// Derived entity index (#254, plan.md 9.1): entities grouped by kind, and
// the ones that never move bucketed into a coarse grid, so "the campfires",
// "the shelter near here" and "trees within range" stop scanning every
// entity. It is a cache, not state: it lives in a WeakMap keyed by the
// SimState, is never saved or hashed, and is rebuilt whenever the entity
// list changes (a different array, a different length, or a new id handed
// out). Every result comes back in entity-list order, so ties resolve
// exactly as the plain scans did. Animals, predators and the dog move, so
// they are never gridded; queries naming them fall back to a plain scan.
import type { EntityState, SimState } from "./state.ts";

export const CELL_SIZE = 4;
const MOVING_KINDS: ReadonlySet<string> = new Set(["animal", "predator", "dog"]);
const NONE: readonly EntityState[] = [];

interface EntityIndex {
  entities: EntityState[];
  length: number;
  nextId: number;
  byKind: Map<string, EntityState[]>;
  cells: Map<number, EntityState[]>;
  order: Map<EntityState, number>;
}

const cache = new WeakMap<SimState, EntityIndex>();

const cellKey = (cx: number, cy: number): number => (cx + 1024) * 4096 + (cy + 1024);

function build(state: SimState): EntityIndex {
  const byKind = new Map<string, EntityState[]>();
  const cells = new Map<number, EntityState[]>();
  const order = new Map<EntityState, number>();
  state.entities.forEach((entity, i) => {
    order.set(entity, i);
    const kindList = byKind.get(entity.kind);
    if (kindList) kindList.push(entity);
    else byKind.set(entity.kind, [entity]);
    if (MOVING_KINDS.has(entity.kind)) return;
    const key = cellKey(Math.floor(entity.x / CELL_SIZE), Math.floor(entity.y / CELL_SIZE));
    const cell = cells.get(key);
    if (cell) cell.push(entity);
    else cells.set(key, [entity]);
  });
  return {
    entities: state.entities, length: state.entities.length, nextId: state.nextId,
    byKind, cells, order,
  };
}

function indexOf(state: SimState): EntityIndex {
  const hit = cache.get(state);
  if (
    hit && hit.entities === state.entities && hit.length === state.entities.length &&
    hit.nextId === state.nextId
  ) return hit;
  const fresh = build(state);
  cache.set(state, fresh);
  return fresh;
}

// Entities of one kind, in entity-list order. Treat the result as read-only.
export function entitiesOfKind(state: SimState, kind: string): readonly EntityState[] {
  return indexOf(state).byKind.get(kind) ?? NONE;
}

// Entities of any of the kinds, in entity-list order.
export function entitiesOfKinds(state: SimState, kinds: readonly string[]): readonly EntityState[] {
  const [only, ...rest] = kinds;
  if (only === undefined) return NONE;
  if (rest.length === 0) return entitiesOfKind(state, only);
  const index = indexOf(state);
  const merged = new Set(kinds).size === kinds.length
    ? kinds.flatMap((kind) => index.byKind.get(kind) ?? NONE)
    : [...new Set(kinds)].flatMap((kind) => index.byKind.get(kind) ?? NONE);
  return merged.sort((a, b) => (index.order.get(a) ?? 0) - (index.order.get(b) ?? 0));
}

// Entities of any of the kinds within `range` tiles (inclusive) of a point,
// in entity-list order.
export function entitiesNear(
  state: SimState, kinds: readonly string[], x: number, y: number, range: number,
): EntityState[] {
  const near = (e: EntityState): boolean => Math.hypot(e.x - x, e.y - y) <= range;
  if (kinds.some((kind) => MOVING_KINDS.has(kind))) {
    return state.entities.filter((e) => kinds.includes(e.kind) && near(e));
  }
  const index = indexOf(state);
  const found: EntityState[] = [];
  const x0 = Math.floor((x - range) / CELL_SIZE);
  const x1 = Math.floor((x + range) / CELL_SIZE);
  const y0 = Math.floor((y - range) / CELL_SIZE);
  const y1 = Math.floor((y + range) / CELL_SIZE);
  for (let cx = x0; cx <= x1; cx++) {
    for (let cy = y0; cy <= y1; cy++) {
      for (const entity of index.cells.get(cellKey(cx, cy)) ?? NONE) {
        if (kinds.includes(entity.kind) && near(entity)) found.push(entity);
      }
    }
  }
  return found.sort((a, b) => (index.order.get(a) ?? 0) - (index.order.get(b) ?? 0));
}
