// Direct control (plan.md RW-1): the player steers the hero. A steer order
// holds a world direction; he moves every step until it changes, sliding
// along anything impassable.
import { SNEAK_SPEED_SHARE } from "../rules/animals.ts";
import { passable, speedMultiplier } from "../rules/terrain.ts";
import { interruptAction } from "./actions.ts";
import { STEP_HZ } from "./constants.ts";
import { slipHeading } from "./daimon.ts";
import { fleetSpeed } from "./daimon-state.ts";
import type { SimEvent } from "./events.ts";
import { clearMovement } from "./movement.ts";
import { wakeActor } from "./needs.ts";
import type { ActorState, SimState } from "./state.ts";

export const RUN_SPEED_SHARE = 1.5;
export const RUN_MIN_ENERGY = 10;
// On top of the usual drain for moving: one more 1.25 per game hour (37.5 s).
const RUN_ENERGY_PER_STEP = 1.25 / (37.5 * STEP_HZ);

// A zero direction stops a steered walk and leaves any other order alone.
export function applySteer(
  actor: ActorState, dx: number, dy: number, run: boolean, events: SimEvent[],
): string | null {
  if (!Number.isFinite(dx) || !Number.isFinite(dy)) return "steer direction is not finite";
  const length = Math.hypot(dx, dy);
  if (length === 0) {
    if (actor.order?.kind === "steer") {
      actor.order = null;
      events.push({ type: "orderCleared", actor: actor.id });
    }
    return null;
  }
  const order = { kind: "steer" as const, dx: dx / length, dy: dy / length, run };
  if (actor.order?.kind !== "steer") {
    wakeActor(actor, events);
    actor.task = null;
    interruptAction(actor, "newOrder", events);
    clearMovement(actor);
    events.push({ type: "orderSet", actor: actor.id, orderKind: "steer" });
  }
  actor.order = order;
  return null;
}

export function updateSteering(state: SimState): void {
  for (const actor of state.actors) steerStep(state, actor);
}

function steerStep(state: SimState, actor: ActorState): void {
  if (actor.dead || actor.asleep) return;
  const order = actor.order?.kind === "steer" ? actor.order : null;
  const slip = slipHeading(state, actor); // the daimon may bend or take the walk
  const heading = slip ?? order;
  if (!heading || (heading.dx === 0 && heading.dy === 0)) return;
  const fleet = fleetSpeed(state, actor);
  const sneaking = fleet === null && !!actor.sneak;
  const running = fleet === null && !sneaking && !!order?.run && actor.needs.energy >= RUN_MIN_ENERGY;
  if (running) actor.needs.energy = Math.max(0, actor.needs.energy - RUN_ENERGY_PER_STEP);
  const ground = speedMultiplier(state.world, Math.floor(actor.x), Math.floor(actor.y));
  const distance = ((fleet ?? actor.speed) * ground * (running ? RUN_SPEED_SHARE : sneaking ? SNEAK_SPEED_SHARE : 1) * (slip?.pace ?? 1)) / STEP_HZ;
  const x = actor.x + heading.dx * distance;
  if (passable(state.world, Math.floor(x), Math.floor(actor.y))) actor.x = x;
  const y = actor.y + heading.dy * distance;
  if (passable(state.world, Math.floor(actor.x), Math.floor(y))) actor.y = y;
  actor.facing = Math.atan2(heading.dy, heading.dx);
}
