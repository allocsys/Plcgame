// Campfires burn in real time (S2-T4): fuel is steps of burning
// left, lit fires spend one a step, and going out is an event. The
// dead campfire stays as an entity to relight. Warmth reaches needs
// through nearLitFire (sim/context.ts); weather drain and the old
// automatic low-fire stoke arrive with weather and companions.

import type { SimEvent } from "./events.ts";
import type { SimState } from "./state.ts";

export function updateFires(state: SimState, events: SimEvent[]): void {
  for (const entity of state.entities) {
    if (entity.kind !== "campfire" || !entity.lit) continue;
    entity.fuelSteps -= 1;
    if (entity.fuelSteps <= 0) {
      entity.fuelSteps = 0;
      entity.lit = false;
      events.push({ type: "fireOut", entity: entity.id });
    }
  }
}
