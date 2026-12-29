// Tap targeting (plan.md 11.14, todo #7): which thing or actor is under
// a finger. Pure over sim state and the last drawn frame; main.ts only
// wires the results to commands and the radial wheel.
import { BUILDING_KINDS } from "../rules/buildings.ts";
import { hasTool } from "../rules/tools.ts";
import type { Point } from "../render/iso.ts";
import { toScreen } from "../render/iso.ts";
import { up } from "../render/paint.ts";
import type { FrameInfo } from "../render/renderer.ts";
import { actionsFor } from "../rules/entities.ts";
import { isBuiltWell } from "../sim/cool-store.ts";
import { rawCount } from "../sim/inventory.ts";
import type { SimState } from "../sim/state.ts";
import type { Wheel } from "../ui/wheel-model.ts";
import { entityWheel } from "../ui/wheel-model.ts";

// Within a thumb's radius, front-most winning near-ties. Pick
// centres sit where the thing is drawn (a tree's canopy, not its
// foot), so each kind lifts its centre by a few px.
const PICK_LIFT: Record<string, number> = {
  tree: 12, bush: 4, rocks: 6, water: 0, swamp: 2, campfire: 4, item: 3, animal: 4,
  trap: 3, dog: 5, shelter: 8, rack: 6, storage: 2, firepit: 3,
  lookout: 14, garden: 2, bench: 5, kiln: 6, wellhouse: 6, mill: 6, chest: 4, cookpot: 4, wall: 8, gate: 8, forge: 8, site: 6, bed: 3, raft: 6,
};
const PICK_RADIUS_PX = 40;

export function pickEntityAt(state: SimState, frame: FrameInfo, point: Point): number | null {
  const { cam, view } = frame;
  let best: number | null = null;
  let bestDist = PICK_RADIUS_PX;
  let bestDepth = -1;
  for (const entity of state.entities) {
    if (entity.kind === "animal" && entity.animalMode === "gone") continue;
    if (entity.kind === "predator") continue; // not tappable; run or find fire
    if (entity.kind === "site" && !entity.seen) continue; // unfound
    const p = toScreen(view, entity.x, entity.y);
    const lift = up(state.world.tiles, Math.floor(entity.x), Math.floor(entity.y)) +
      (PICK_LIFT[entity.kind] ?? 0);
    const sx = p.x * cam.zoom + cam.tx;
    const sy = (p.y - lift) * cam.zoom + cam.ty;
    const dist = Math.hypot(sx - point.x, sy - point.y);
    const depth = entity.x + entity.y;
    if (dist < bestDist - 6 || (dist <= bestDist && depth > bestDepth)) {
      if (dist <= PICK_RADIUS_PX) {
        best = entity.id;
        bestDist = Math.min(bestDist, dist);
        bestDepth = depth;
      }
    }
  }
  return best;
}

// Actors are picked tighter than things (a thumb near the hero still
// finds the thing behind him); the hero and companions open their wheel
// on a tap.
const PICK_ACTOR_PX = 34;

export function pickActorAt(state: SimState, frame: FrameInfo, point: Point): number | null {
  const { cam, view } = frame;
  let best: number | null = null;
  let bestDist = PICK_ACTOR_PX;
  for (const actor of state.actors) {
    if (actor.fate === "deserted") continue;
    const p = toScreen(view, actor.x, actor.y);
    const lift = up(state.world.tiles, Math.floor(actor.x), Math.floor(actor.y)) + 10;
    const sx = p.x * cam.zoom + cam.tx;
    const sy = (p.y - lift) * cam.zoom + cam.ty;
    const dist = Math.hypot(sx - point.x, sy - point.y);
    if (dist <= bestDist) {
      best = actor.id;
      bestDist = dist;
    }
  }
  return best;
}

const KIND_NAMES: Record<string, string> = {
  tree: "Trees", bush: "Berry bush", rocks: "Rocks", water: "Water",
  swamp: "Swamp", campfire: "Campfire", item: "On the ground",
  trap: "Trap", dog: "Dog", shelter: "Shelter", rack: "Drying rack",
  storage: "Storage pit", firepit: "Firepit", lookout: "Lookout",
  garden: "Garden plot", bench: "Workbench", kiln: "Kiln", wellhouse: "Well-house", chest: "Chest", cookpot: "Cooking pot", wall: "Wall", gate: "Gate", forge: "Forge", site: "Found place",
  bed: "Bed of leaves", raft: "Barge",
};

// The tap wheel for a thing: its actions (obvious first), each
// an interact order with that action. Null when it has none.
export function entityWheelFor(state: SimState, entityId: number, heroId: number): Wheel | null {
  const entity = state.entities.find((e) => e.id === entityId);
  const hero = state.actors[0];
  if (!entity || !hero) return null;
  const actions = actionsFor(entity.kind, {
    lit: entity.lit,
    hasRaw: rawCount(hero) > 0,
    hasDirtyWater: hero.water.dirty > 0,
    item: entity.item,
    species: entity.species,
    dogFollowing: state.dog.following,
    dogTamed: state.dog.state === "tamed",
    hut: entity.hut, cap: entity.cap, ins: entity.ins,
    level: entity.level,
    planted: entity.plantedStep >= 0,
    ripe: entity.plantedStep >= 0 && state.step >= entity.doneStep,
    looted: entity.looted,
    dryingReady: entity.drying.some((b) => state.step >= b.doneStep),
    dryingCount: entity.drying.length,
    hull: entity.hull, size: entity.size,
  });
  const tear = state.newPlay && (BUILDING_KINDS.includes(entity.kind) || isBuiltWell(entity)) &&
    hasTool(hero.tools, "hammer");
  if (!actions.length && !tear) return null;
  const title = (entity.kind === "animal" || entity.kind === "site") && entity.species
    ? entity.species[0]?.toUpperCase() + entity.species.slice(1)
    : entity.kind === "shelter" && entity.hut ? "Hut"
    : KIND_NAMES[entity.kind] ?? entity.kind;
  const wheel = entityWheel(title, actions, heroId, entityId);
  if (tear) wheel.items.push({ id: "demolish", label: "Take down", command: { kind: "demolish", actor: heroId, target: entityId } });
  return wheel;
}
