// A hammer takes a building down and gives half back (plan.md section 18).
// Stores must be emptied first, so nothing is ever thrown away. A well
// the player sank is his to take down too; the village well is not.
import { BUILDING_KINDS, WELLHOUSE_NEAR_WELL, buildingDef } from "../rules/buildings.ts";
import { wallKey } from "../rules/terrain.ts";
import { useTool, hasTool } from "../rules/tools.ts";
import { isBuiltWell } from "./cool-store.ts";
import { dropBeside } from "./drop.ts";
import type { SimEvent } from "./events.ts";
import { findEntity, type ActorState, type EntityId, type SimState } from "./state.ts";

const REACH = 2;

export function applyDemolish(
  state: SimState, actor: ActorState, target: EntityId, events: SimEvent[],
): string | null {
  if (!state.newPlay || actor !== state.actors[0]) return "only you can take it down";
  const entity = findEntity(state, target);
  const well = entity !== undefined && isBuiltWell(entity);
  if (!entity || (!well && !BUILDING_KINDS.includes(entity.kind))) {
    return "that cannot be taken down";
  }
  if (!hasTool(actor.tools, "hammer")) return "you need a hammer";
  if (Math.hypot(entity.x - actor.x, entity.y - actor.y) > REACH) return "stand closer";
  if (entity.stored.length || entity.drying.length) return "empty it first";
  // A well-house was raised beside this well for its cool cellar;
  // it comes down first, so no era building is left orphaned.
  if (well && state.entities.some((e) => e.kind === "wellhouse" &&
      Math.hypot(e.x - entity.x, e.y - entity.y) <= WELLHOUSE_NEAR_WELL)) {
    return "the well-house stands by it: take that down first";
  }
  const defId = well ? "well" : entity.kind;
  const cost: Record<string, number> = { ...buildingDef(defId)?.make };
  if (entity.hut) {
    for (const [m, n] of Object.entries(buildingDef("hut")!.make)) cost[m] = (cost[m] ?? 0) + n;
  }
  state.entities.splice(state.entities.indexOf(entity), 1);
  delete state.world.walls?.[wallKey(Math.floor(entity.x), Math.floor(entity.y))];
  // Nobody keeps working on a thing that is gone: a companion sent
  // to fill at the well (or use any building) stops where he stands.
  for (const other of state.actors) {
    if (other.action?.targetId === entity.id) other.action = null;
    if ((other.order?.kind === "interact" && other.order.target === entity.id) ||
        (other.order?.kind === "doAction" && other.order.target === entity.id)) {
      other.order = null;
      other.path = [];
      other.pathIndex = 0;
    }
    other.queue = other.queue.filter((job) => job.kind !== "do" || job.target !== entity.id);
  }
  for (const [item, n] of Object.entries(cost)) {
    if (n >= 2) dropBeside(state, actor, item, Math.floor(n / 2));
  }
  const worn = useTool(actor.tools, "hammer");
  const name = entity.hut ? "hut" : buildingDef(defId)?.name ?? entity.kind;
  events.push({ type: "note", actor: actor.id, text: `You take down the ${name}.${worn ? ` ${worn}` : ""}` });
  return null;
}
