// Id lookup through a derived map (same invalidation as the spatial
// index: entity array identity, length, next id), so the many
// per-step target lookups stop scanning every entity. First in
// entity-list order wins, exactly as a plain find returned. The
// cache is derived, never saved; structural typing keeps this
// below state.ts in the import graph.
import type { EntityState } from "./entity-state.ts";

interface EntityHolder { entities: EntityState[]; nextId: number }
const entityMaps = new WeakMap<EntityHolder, {
  entities: EntityState[]; length: number; nextId: number;
  byId: Map<number, EntityState>;
}>();
export function findEntity(
  state: EntityHolder, id: number,
): EntityState | undefined {
  let hit = entityMaps.get(state);
  if (!hit || hit.entities !== state.entities ||
      hit.length !== state.entities.length || hit.nextId !== state.nextId) {
    const byId = new Map<number, EntityState>();
    for (const e of state.entities) if (!byId.has(e.id)) byId.set(e.id, e);
    hit = { entities: state.entities, length: state.entities.length,
      nextId: state.nextId, byId };
    entityMaps.set(state, hit);
  }
  return hit.byId.get(id);
}
