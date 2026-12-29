// Campfires burn in real time (S2-T4): fuel is steps of burning
// left, lit fires spend one a step, and going out is an event. The
// dead campfire stays as an entity to relight. Warmth reaches needs
// through nearLitFire (sim/context.ts). Rain and storm burn an open
// fire down faster (S3-T1: wx drain 2 in rain, 3 in storm, blended
// over the evening turn); the old automatic low-fire stoke arrives
// with companions. Firepit drainShare arrives with buildings.

import { wxAtStep } from "../rules/weather.ts";
import { FIRE_LEVELS } from "../rules/fire.ts";
import { fireLevelNear } from "./camp.ts";
import { entitiesOfKind } from "./spatial.ts";
import type { SimEvent } from "./events.ts";
import type { SimState } from "./state.ts";

export function updateFires(state: SimState, events: SimEvent[]): void {
  const drain = wxAtStep(state.seed, state.step).drain;
  for (const entity of entitiesOfKind(state, "campfire")) {
    if (!entity.lit) continue;
    // Fireplace levels shrug off weather drain (S6-T1): the
    // excess over a calm burn is scaled by drainShare.
    const level = fireLevelNear(state, entity.x, entity.y);
    const share = FIRE_LEVELS[level]?.drainShare ?? 1;
    entity.fuelSteps -= 1 + Math.max(0, drain - 1) * share;
    if (entity.fuelSteps <= 0) {
      entity.fuelSteps = 0;
      entity.lit = false;
      events.push({ type: "fireOut", entity: entity.id });
    }
  }
}
