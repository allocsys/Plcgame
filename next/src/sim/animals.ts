// Animals alive in real time (S3-T2): plain-data entities that
// graze, wander around home and bolt from the hero, on the sim PRNG
// in entity order so a replay is identical. No pathfinding: a leg is
// a heading, terrain-checked per step (land animals never enter
// water, fish never leave it, crabs/turtles keep to the shore band
// of their home tiles). Counts are capped at spawn (MAX_ANIMALS),
// so this loop is bounded work per step.
//
// Depletion: the animal's stock (hunt/forage/fish, rules/entities.ts)
// is the local population. A successful take that spends the last
// whole unit sends the animal "gone" (hidden, unhuntable) until
// regrowth brings a whole unit back, when it reappears at home --
// the old spent()/usedAt timing, rescaled to steps.

import {
  ANIMAL_MOVE,
  FLEE_STEPS,
  GRAZE_STEPS_MIN,
  GRAZE_STEPS_SPAN,
  SECOND_WIND_CHANCE,
  SECOND_WIND_RADIUS,
  animalAct,
  animalDef,
} from "../rules/animals.ts";
import type { AnimalKind } from "../rules/animals.ts";
import { stockAvailable } from "../rules/entities.ts";
import { tileAt } from "../rules/terrain.ts";
import { STEP_HZ } from "../rules/time-scale.ts";
import { nextFloat } from "./rng.ts";
import { sneakShare } from "./sneak.ts";
import { entitiesOfKind } from "./spatial.ts";
import type { ActorState, EntityState, SimState } from "./state.ts";

export function isAnimal(entity: EntityState): boolean {
  return entity.kind === "animal" && entity.species !== null;
}

export function animalGone(entity: EntityState): boolean {
  return entity.animalMode === "gone";
}

// Send an animal bolting away from a point (a failed hunt, a shot
// that missed). Deterministic: heading is pure geometry.
export function fleeFrom(entity: EntityState, x: number, y: number): void {
  if (!isAnimal(entity) || animalGone(entity)) return;
  entity.heading = Math.atan2(entity.y - y, entity.x - x);
  entity.animalMode = "flee";
  entity.modeSteps = FLEE_STEPS;
}

// After a successful take: if the stock is spent the animal is gone
// until regrowth; otherwise the next of the population bolts.
export function afterTake(
  state: SimState, entity: EntityState, actor: ActorState, takenAct?: string,
): void {
  if (!isAnimal(entity)) return;
  const act = takenAct ?? animalAct(entity.species as string) ?? "hunt";
  const stock = entity.stocks[act];
  if (stock && stockAvailable(stock, act, state.step) < 1) {
    entity.animalMode = "gone";
    entity.modeSteps = 0;
    entity.x = entity.homeX;
    entity.y = entity.homeY;
    return;
  }
  fleeFrom(entity, actor.x, actor.y);
}

// Someone is mid-hunt on this animal: it is held in the shot, so it
// neither bolts nor wanders while the strike is lined up (todo #3/#4).
// Per-step actor facts the animal loop reads for every animal:
// who is mid-hunt on what, and each actor's sneak share. Computed
// once; actors do not move or change orders during updateAnimals.
interface ActorFacts { hunted: Set<number>; sneak: Map<ActorState, number> }
function actorFacts(state: SimState): ActorFacts {
  const hunted = new Set<number>();
  const sneak = new Map<ActorState, number>();
  for (const actor of state.actors) {
    if (actor.dead) continue;
    if (actor.action?.actionId === "hunt" && actor.action.targetId !== null) {
      hunted.add(actor.action.targetId);
    }
    sneak.set(actor, sneakShare(state, actor));
  }
  return { hunted, sneak };
}

function nearestActor(state: SimState, entity: EntityState, facts: ActorFacts): { actor: ActorState; dist: number } | null {
  let best: ActorState | null = null;
  let bestDist = Number.POSITIVE_INFINITY;
  for (const actor of state.actors) {
    if (actor.dead) continue;
    // Distance as the animal feels it: a sneaking hunter counts as
    // further away, which is the same as a smaller flee radius.
    const d = Math.hypot(actor.x - entity.x, actor.y - entity.y) / (facts.sneak.get(actor) ?? 1);
    if (d < bestDist) {
      bestDist = d;
      best = actor;
    }
  }
  return best ? { actor: best, dist: bestDist } : null;
}

// Can the animal stand at this point? Home terrain, or (land
// species wandering off home) any dry land; fish stay in water;
// shore species stay on sand or their home tile.
function canStand(state: SimState, entity: EntityState, x: number, y: number): boolean {
  const code = tileAt(state.world, Math.floor(x), Math.floor(y));
  if (!code) return false;
  const def = animalDef(entity.species);
  if (!def) return false;
  if (entity.species === "fish") return code === "W";
  if (code === "W") return false;
  if (def.shore) return code === "S" || def.homes.includes(code);
  return true;
}

function move(state: SimState, entity: EntityState, speed: number): void {
  const dist = speed / STEP_HZ;
  const nx = entity.x + Math.cos(entity.heading) * dist;
  const ny = entity.y + Math.sin(entity.heading) * dist;
  if (canStand(state, entity, nx, ny)) {
    entity.x = nx;
    entity.y = ny;
    return;
  }
  // Slide along one axis, else turn aside deterministically.
  if (canStand(state, entity, nx, entity.y)) entity.x = nx;
  else if (canStand(state, entity, entity.x, ny)) entity.y = ny;
  else entity.heading += 2.4;
}

export function updateAnimals(state: SimState): void {
  const facts = actorFacts(state);
  for (const entity of entitiesOfKind(state, "animal")) {
    if (!isAnimal(entity)) continue;
    const kind = entity.species as AnimalKind;
    const def = ANIMAL_MOVE[kind];
    if (!def) continue;

    if (entity.animalMode === "gone") {
      const act = animalAct(kind) ?? "hunt";
      const stock = entity.stocks[act];
      if (!stock || stockAvailable(stock, act, state.step) >= 1) {
        entity.animalMode = "graze";
        entity.modeSteps = GRAZE_STEPS_MIN;
        entity.x = entity.homeX;
        entity.y = entity.homeY;
      }
      continue;
    }

    // A wounded boar winding up or charging is moved by sim/boar.ts.
    if (entity.animalMode === "windup" || entity.animalMode === "charge") continue;

    // One already bolting keeps running; the hunt then fails on distance.
    if (entity.animalMode !== "flee" && facts.hunted.has(entity.id)) continue;

    // Bolt from a close hero (fish shoals do not flee; they are
    // fished from the bank). Entering flee draws no rng.
    const near = nearestActor(state, entity, facts);
    if (near && def.fleeRadius > 0 && near.dist < def.fleeRadius && entity.animalMode !== "flee") {
      fleeFrom(entity, near.actor.x, near.actor.y);
    }

    entity.modeSteps -= 1;
    if (entity.animalMode === "flee") {
      move(state, entity, def.fleeSpeed);
      if (entity.modeSteps <= 0) {
        // A hunter still on its heels: it may bolt again instead of
        // standing for the strike (the roll is drawn only then).
        const onHeels = near !== null && def.fleeRadius > 0 && near.dist < def.fleeRadius * SECOND_WIND_RADIUS;
        if (onHeels && nextFloat(state) < SECOND_WIND_CHANCE) {
          fleeFrom(entity, near.actor.x, near.actor.y);
          continue;
        }
        entity.animalMode = "graze";
        entity.modeSteps = GRAZE_STEPS_MIN + Math.floor(nextFloat(state) * GRAZE_STEPS_SPAN);
      }
      continue;
    }
    if (entity.animalMode === "wander") {
      move(state, entity, def.wanderSpeed);
      // Leash: strayed past home radius, head back.
      if (Math.hypot(entity.x - entity.homeX, entity.y - entity.homeY) > def.homeRadius) {
        entity.heading = Math.atan2(entity.homeY - entity.y, entity.homeX - entity.x);
      }
      if (entity.modeSteps <= 0) {
        entity.animalMode = "graze";
        entity.modeSteps = GRAZE_STEPS_MIN + Math.floor(nextFloat(state) * GRAZE_STEPS_SPAN);
      }
      continue;
    }
    // Graze (and any unknown mode): stand, then wander a leg.
    if (entity.modeSteps <= 0) {
      entity.animalMode = "wander";
      entity.heading = nextFloat(state) * Math.PI * 2;
      entity.modeSteps = GRAZE_STEPS_MIN + Math.floor(nextFloat(state) * GRAZE_STEPS_SPAN);
    }
  }
}
