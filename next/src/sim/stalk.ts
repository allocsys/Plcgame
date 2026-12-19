// Stalking (HUNT-CHASE): a hunt with no bow starts from HUNT_STALK_RANGE,
// and while the strike is lined up the hunter creeps in on the held prey
// at sneaking pace instead of standing where the hunt began. Prey that
// has slipped past the hunter's stalking range is not followed (the hunt
// ends in a miss, sim/effects-gather.ts). Companions hunt the same way.
import { SNEAK_SPEED_SHARE } from "../rules/animals.ts";
import { HUNT_REACH } from "../rules/entities.ts";
import { passable, speedMultiplier } from "../rules/terrain.ts";
import { isAnimal } from "./animals.ts";
import { STEP_HZ } from "./constants.ts";
import { distanceTo } from "./context.ts";
import { bowReady, stalkRangeOf } from "./ranged.ts";
import type { SimState } from "./state.ts";
import { findEntity } from "./state.ts";

// Creep until this close: inside HUNT_REACH, with a little to spare.
export const STALK_CLOSE = HUNT_REACH - 0.6;

export function updateStalk(state: SimState): void {
  for (const actor of state.actors) {
    const running = actor.action;
    if (!running || actor.dead || running.actionId !== "hunt" || running.targetId === null) continue;
    if (bowReady(actor)) continue; // a drawn bow stands and shoots
    const prey = findEntity(state, running.targetId);
    if (!prey || !isAnimal(prey) || prey.animalMode === "gone") continue;
    const dist = distanceTo(actor, prey);
    if (dist <= STALK_CLOSE || dist > stalkRangeOf(actor) + 0.5) continue;
    const dx = prey.x - actor.x;
    const dy = prey.y - actor.y;
    const speed = actor.speed * speedMultiplier(state.world, Math.floor(actor.x), Math.floor(actor.y));
    const stride = Math.min(dist - STALK_CLOSE, (speed * SNEAK_SPEED_SHARE) / STEP_HZ);
    const nx = actor.x + (dx / dist) * stride;
    const ny = actor.y + (dy / dist) * stride;
    actor.facing = Math.atan2(dy, dx);
    if (passable(state.world, Math.floor(nx), Math.floor(ny))) {
      actor.x = nx;
      actor.y = ny;
    } else if (passable(state.world, Math.floor(nx), Math.floor(actor.y))) {
      actor.x = nx;
    } else if (passable(state.world, Math.floor(actor.x), Math.floor(ny))) {
      actor.y = ny;
    }
  }
}
