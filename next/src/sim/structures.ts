// What walls, gates and wells need beyond a plain building.
import { WELL_SPACING } from "../rules/buildings.ts";
import { wallKey } from "../rules/terrain.ts";
import { wellCount, wellWithin } from "./cool-store.ts";
import type { EntityState, SimState } from "./state.ts";

const isBarrier = (kind: string): kind is "wall" | "gate" => kind === "wall" || kind === "gate";

export function structureRefusal(
  state: SimState, kind: string, at: { x: number; y: number }, placed: boolean,
): string | null {
  if (kind === "well") {
    return wellCount(state) >= 2 || wellWithin(state, at, WELL_SPACING) ? "There is a well close by already." : null;
  }
  if (!isBarrier(kind)) return null;
  if (!placed) return "Pick the tile it should stand on.";
  const onTile = (p: { x: number; y: number }): boolean =>
    Math.floor(p.x) === Math.floor(at.x) && Math.floor(p.y) === Math.floor(at.y);
  const taken = state.actors.some((a) => !a.dead && onTile(a)) ||
    state.entities.some((e) => (e.kind === "animal" || e.kind === "predator" || e.kind === "dog") && onTile(e));
  return taken ? "Someone is standing there." : null;
}

export function finishStructure(state: SimState, kind: string, entity: EntityState): void {
  if (kind === "well") {
    entity.species = "well";
    entity.seen = true;
    entity.built = true;
  }
  if (isBarrier(kind)) (state.world.walls ??= {})[wallKey(Math.floor(entity.x), Math.floor(entity.y))] = kind;
}
