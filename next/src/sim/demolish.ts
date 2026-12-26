// A hammer takes a building down and gives half back (plan.md section 18).
// Stores must be emptied first, so nothing is ever thrown away.
import { BUILDING_KINDS, buildingDef } from "../rules/buildings.ts";
import { wallKey } from "../rules/terrain.ts";
import { useTool, hasTool } from "../rules/tools.ts";
import { dropBeside } from "./drop.ts";
import type { SimEvent } from "./events.ts";
import { findEntity, type ActorState, type EntityId, type SimState } from "./state.ts";

const REACH = 2;

export function applyDemolish(
  state: SimState, actor: ActorState, target: EntityId, events: SimEvent[],
): string | null {
  if (!state.newPlay || actor !== state.actors[0]) return "only you can take it down";
  const entity = findEntity(state, target);
  if (!entity || !BUILDING_KINDS.includes(entity.kind)) return "that cannot be taken down";
  if (!hasTool(actor.tools, "hammer")) return "you need a hammer";
  if (Math.hypot(entity.x - actor.x, entity.y - actor.y) > REACH) return "stand closer";
  if (entity.stored.length || entity.drying.length) return "empty it first";
  const cost: Record<string, number> = { ...buildingDef(entity.kind)?.make };
  if (entity.hut) {
    for (const [m, n] of Object.entries(buildingDef("hut")!.make)) cost[m] = (cost[m] ?? 0) + n;
  }
  state.entities.splice(state.entities.indexOf(entity), 1);
  delete state.world.walls?.[wallKey(Math.floor(entity.x), Math.floor(entity.y))];
  for (const [item, n] of Object.entries(cost)) {
    if (n >= 2) dropBeside(state, actor, item, Math.floor(n / 2));
  }
  const worn = useTool(actor.tools, "hammer");
  const name = entity.hut ? "hut" : buildingDef(entity.kind)?.name ?? entity.kind;
  events.push({ type: "note", actor: actor.id, text: `You take down the ${name}.${worn ? ` ${worn}` : ""}` });
  return null;
}
