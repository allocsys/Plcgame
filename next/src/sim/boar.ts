// The wounded boar's charge in new play (plan.md section 5).
import { hardness } from "./hardness.ts";
import * as C from "../rules/combat.ts";
import { beastPassable } from "../rules/terrain.ts";
import { STEP_HZ } from "../rules/time-scale.ts";
import { interruptAction } from "./actions.ts";
import type { SimEvent } from "./events.ts";
import { wakeActor } from "./needs.ts";
import { nextFloat } from "./rng.ts";
import type { ActorState, EntityState, SimState } from "./state.ts";
import { entitiesOfKind } from "./spatial.ts";

// The line is fixed here, at the start of the wind-up.
export function startBoarWindup(boar: EntityState, at: ActorState): void {
  boar.heading = Math.atan2(at.y - boar.y, at.x - boar.x);
  boar.animalMode = "windup";
  boar.modeSteps = C.BOAR_WINDUP;
}

export function updateBoars(state: SimState, events: SimEvent[]): void {
  for (const boar of entitiesOfKind(state, "animal")) {
    if (boar.species !== "boar") continue;
    if (boar.animalMode === "windup") {
      if (--boar.modeSteps <= 0) {
        boar.animalMode = "charge";
        boar.modeSteps = C.BOAR_CHARGE_STEPS;
      }
    } else if (boar.animalMode === "charge") rush(state, boar, events);
  }
}

function rush(state: SimState, boar: EntityState, events: SimEvent[]): void {
  const stride = C.BOAR_CHARGE_SPEED / STEP_HZ;
  const x = boar.x + Math.cos(boar.heading) * stride;
  const y = boar.y + Math.sin(boar.heading) * stride;
  if (!beastPassable(state.world, Math.floor(x), Math.floor(y))) return rest(boar);
  boar.x = x;
  boar.y = y;
  const hero = state.actors[0];
  if (hero && !hero.dead && state.step >= (hero.fight?.safeUntil ?? 0) &&
      Math.hypot(hero.x - x, hero.y - y) <= C.BOAR_HIT_RADIUS) {
    gore(state, hero, events);
    return rest(boar);
  }
  if (--boar.modeSteps <= 0) rest(boar);
}

function rest(boar: EntityState): void {
  boar.animalMode = "graze";
  boar.modeSteps = C.WOLF_RECOVER;
}

function gore(state: SimState, hero: ActorState, events: SimEvent[]): void {
  hero.needs.hp = Math.max(0, hero.needs.hp - C.BOAR_DAMAGE * hardness(state, hero));
  if (hero.needs.hp <= 0) hero.deathCause = "boar";
  wakeActor(hero, events);
  interruptAction(hero, "danger", events);
  if (nextFloat(state) < C.WOLF_INJURY_CHANCE && hero.injury < 3) hero.injury += 1;
  events.push({ type: "note", actor: hero.id, text: "The boar's tusks tear into you." });
}
