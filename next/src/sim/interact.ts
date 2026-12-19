// Interact order (plan.md 6.5, 11.14, S2-T5): an interact order
// walks the actor within reach of an entity, then starts its obvious
// action, or the wheel choice the order names. If the target
// vanishes, cannot be reached, or the action cannot start on arrival
// (no wood to stoke, the patch picked clean), the order ends with an
// interactFailed event, never a crash and never a lock.

import { defaultActionFor, reachFor } from "../rules/entities.ts";
import { animalGone, isAnimal } from "./animals.ts";
import { passable } from "../rules/terrain.ts";
import { huntRangeOf } from "./ranged.ts";
import { startAction, validateAction } from "./actions.ts";
import { distanceTo } from "./context.ts";
import type { SimEvent } from "./events.ts";
import { rawCount } from "./inventory.ts";
import { clearMovement, startMove } from "./movement.ts";
import type { ActorState, EntityState, SimState } from "./state.ts";
import { findEntity } from "./state.ts";

// Where movement steers to for this entity: its own position when
// that ground is walkable, else the nearest walkable neighbour tile
// centre (the bank beside shore water).
export function approachPoint(
  state: SimState,
  actor: ActorState,
  entity: EntityState,
): { x: number; y: number } | null {
  if (passable(state.world, Math.floor(entity.x), Math.floor(entity.y))) {
    return { x: entity.x, y: entity.y };
  }
  const i = Math.floor(entity.x);
  const j = Math.floor(entity.y);
  let best: { x: number; y: number } | null = null;
  let bestDist = Number.POSITIVE_INFINITY;
  for (const [a, b] of [[0, -1], [1, 0], [0, 1], [-1, 0], [1, 1], [1, -1], [-1, 1], [-1, -1]] as [number, number][]) {
    if (!passable(state.world, i + a, j + b)) continue;
    const point = { x: i + a + 0.5, y: j + b + 0.5 };
    const d = Math.hypot(point.x - actor.x, point.y - actor.y);
    if (d < bestDist) {
      bestDist = d;
      best = point;
    }
  }
  return best;
}

function failOrder(actor: ActorState, target: number, reason: string, events: SimEvent[]): void {
  actor.order = null;
  clearMovement(actor);
  events.push({ type: "interactFailed", actor: actor.id, target, reason });
}

// Start the action of every interact order whose actor is in reach.
// Runs before movement each step, so an actor already beside the
// target acts in the same step the order lands, and a walker stops
// at the edge of reach instead of walking to the centre.
export function updateInteract(state: SimState, events: SimEvent[]): void {
  for (const actor of state.actors) {
    if (actor.dead || actor.action || actor.order?.kind !== "interact") continue;
    const order = actor.order;
    const entity = findEntity(state, order.target);
    if (!entity) {
      failOrder(actor, order.target, "target is gone", events);
      continue;
    }
    if (isAnimal(entity) && animalGone(entity)) {
      failOrder(actor, order.target, "The game has moved off from here.", events);
      continue;
    }
    const action = order.action ?? defaultActionFor(entity.kind, {
      lit: entity.lit,
      hasRaw: rawCount(actor) > 0,
      hasDirtyWater: actor.water.dirty > 0,
      item: entity.item,
      species: entity.species,
      dogFollowing: state.dog.following,
      dogTamed: state.dog.state === "tamed",
      hut: entity.hut, cap: entity.cap, ins: entity.ins,
      level: entity.level,
      planted: entity.plantedStep >= 0,
      ripe: entity.plantedStep >= 0 && state.step >= entity.doneStep,
      looted: entity.looted,
    });
    // A hunt starts from range: a bow shoots, no bow stalks (sim/stalk.ts).
    // Game already bolting is chased, not shot at: the hunt starts once
    // it settles.
    const huntsAnimal = action === "hunt" && isAnimal(entity);
    const ranged = huntsAnimal ? huntRangeOf(actor) : 0;
    const bolting = huntsAnimal && entity.animalMode === "flee";
    if (bolting || distanceTo(actor, entity) > reachFor(entity.kind, entity.species, ranged)) {
      // A living target moves: re-approach it (throttled) instead of
      // failing at the spot it used to stand. Static things keep the
      // old fail-on-arrival.
      if (isAnimal(entity) || entity.kind === "dog") {
        const stale = Math.hypot(entity.x - (order.x ?? entity.x), entity.y - (order.y ?? entity.y)) > 1;
        if ((order.arrived || stale) && state.step - (order.repathStep ?? -999) >= 20) {
          const approach = approachPoint(state, actor, entity);
          if (approach && startMove(state, actor, approach.x, approach.y)) {
            order.x = approach.x;
            order.y = approach.y;
            order.arrived = false;
            order.repathStep = state.step;
          }
        }
        continue;
      }
      if (order.arrived) failOrder(actor, order.target, "cannot reach the target", events);
      continue;
    }
    if (!action) {
      failOrder(actor, order.target, `nothing to do with a ${entity.kind}`, events);
      continue;
    }
    if (action === "sleep") {
      // Sleep where the shelter/cave is (capacity judged by cover).
      clearMovement(actor);
      actor.order = { kind: "sleep" };
      actor.collapseStepsLeft = 0;
      if (!actor.asleep) {
        actor.asleep = true;
        events.push({ type: "fellAsleep", actor: actor.id });
      }
      continue;
    }
    const reason = validateAction(state, actor, action, entity.id);
    if (reason) {
      failOrder(actor, order.target, reason, events);
      continue;
    }
    clearMovement(actor);
    actor.facing = Math.atan2(entity.y - actor.y, entity.x - actor.x);
    startAction(state, actor, action, entity.id, events);
  }
}
