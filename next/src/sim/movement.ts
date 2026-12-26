// Actor movement: moveTo and interact orders (walk within reach, then
// sim/interact.ts starts the action), path searches under a shared per-step
// expansion budget, and smooth steering along the smoothed path with float
// positions (plan.md 6.5, 12.4). A new moveTo redirects at once; stop and
// any other order halt the actor; an unreachable target emits pathFailed
// and leaves the actor idle, never a crash.

import { SNEAK_SPEED_SHARE, SNEAK_XP_PER_STEP } from "../rules/animals.ts";
import { passable, speedMultiplier } from "../rules/terrain.ts";
import { fleetSpeed } from "./daimon-state.ts";
import { ARRIVAL_TOLERANCE, PATH_EXPANSION_BUDGET, STEP_HZ } from "./constants.ts";
import type { SimEvent } from "./events.ts";
import { advancePathSearch, createPathSearch } from "./pathfinding.ts";
import { isSneaking } from "./sneak.ts";
import type { ActorState, SimState } from "./state.ts";

// Halt movement without touching the recorded order.
export function clearMovement(actor: ActorState): void {
  actor.path = [];
  actor.pathIndex = 0;
  actor.search = null;
}

// Begin walking to a world point. Returns false (and leaves the actor
// stopped) when the target tile itself is outside the island or impassable;
// a passable but enclosed target is discovered by the search instead.
export function startMove(state: SimState, actor: ActorState, x: number, y: number): boolean {
  clearMovement(actor);
  if (!passable(state.world, Math.floor(x), Math.floor(y))) return false;
  actor.search = createPathSearch(state.world, actor.x, actor.y, x, y);
  return true;
}

// Advance every walking actor by one fixed step: moveTo orders, and
// interact orders still on their way (not arrived, no action running).
// Searches share PATH_EXPANSION_BUDGET expansions for the step, in
// actor order.
export function updateMovement(state: SimState, events: SimEvent[]): void {
  let budget = PATH_EXPANSION_BUDGET;
  for (const actor of state.actors) {
    if (!actor.order) continue;
    if (actor.order.kind === "interact" && (actor.action || actor.order.arrived)) continue;
    if (actor.order.kind !== "moveTo" && actor.order.kind !== "interact") continue;
    const target = actor.order;
    if (target.x === undefined || target.y === undefined) continue;
    if (actor.search) {
      const outcome = advancePathSearch(state.world, actor.search, actor.x, actor.y, budget);
      budget -= outcome.expansionsUsed;
      if (outcome.status === "pending") continue; // stands still, resumes next step
      actor.search = null;
      if (outcome.status === "failed") {
        const order = actor.order;
        actor.order = null;
        clearMovement(actor);
        if (order.kind === "interact") {
          events.push({
            type: "interactFailed",
            actor: actor.id,
            target: order.target,
            reason: "no path to the target",
          });
        } else {
          events.push({
            type: "pathFailed",
            actor: actor.id,
            x: target.x,
            y: target.y,
            reason: "no path to the target",
          });
        }
        continue;
      }
      actor.path = outcome.path;
      actor.pathIndex = 0;
    }
    steer(state, actor, target.x, target.y, events);
  }
}

// Walk along the remaining waypoints for one step's worth of distance,
// scaled by the speed multiplier of the ground under the actor.
function steer(
  state: SimState,
  actor: ActorState,
  targetX: number,
  targetY: number,
  events: SimEvent[],
): void {
  const multiplier = speedMultiplier(state.world, Math.floor(actor.x), Math.floor(actor.y));
  // Creeping up on prey (todo #2): half pace, and the practice trains the skill (todo #6).
  const sneaking = isSneaking(state, actor);
  if (sneaking) actor.skillXp.sneaking = (actor.skillXp.sneaking ?? 0) + SNEAK_XP_PER_STEP;
  let distance = ((fleetSpeed(state, actor) ?? actor.speed) * multiplier * (sneaking ? SNEAK_SPEED_SHARE : 1)) / STEP_HZ;
  while (actor.pathIndex < actor.path.length) {
    const waypoint = actor.path[actor.pathIndex];
    if (!waypoint) break;
    const dx = waypoint.x - actor.x;
    const dy = waypoint.y - actor.y;
    const remaining = Math.hypot(dx, dy);
    const isFinal = actor.pathIndex === actor.path.length - 1;
    if (isFinal && remaining <= ARRIVAL_TOLERANCE) {
      arrive(actor, targetX, targetY, events);
      return;
    }
    if (remaining <= distance) {
      actor.x = waypoint.x;
      actor.y = waypoint.y;
      if (remaining > 0) actor.facing = Math.atan2(dy, dx);
      distance -= remaining;
      actor.pathIndex += 1;
      continue;
    }
    if (distance > 0 && remaining > 0) {
      actor.x += (dx / remaining) * distance;
      actor.y += (dy / remaining) * distance;
      actor.facing = Math.atan2(dy, dx);
    }
    return;
  }
  // Path exhausted (snapped onto the final waypoint this step).
  arrive(actor, targetX, targetY, events);
}

function arrive(actor: ActorState, x: number, y: number, events: SimEvent[]): void {
  clearMovement(actor);
  if (actor.order?.kind === "interact") {
    // Within reach or not, walking is done: sim/interact.ts starts
    // the action next step, or fails the order if reach fell short.
    actor.order.arrived = true;
    return;
  }
  actor.order = null;
  events.push({ type: "arrived", actor: actor.id, x, y });
}
