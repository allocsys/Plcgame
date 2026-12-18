// One party update per step (todo #15): on the manage beat an
// autonomous hero first hands out work (hero-manage.ts), then the
// companions decide as usual (party-decide.ts). It sits above both
// because hero-manage uses party-orders, which uses party-decide.

import type { SimEvent } from "./events.ts";
import { MANAGE_BEAT, heroManages } from "./hero-manage.ts";
import { heroAutonomous, updateCompanions } from "./party-decide.ts";
import type { SimState } from "./state.ts";
import { heroOf } from "./state.ts";

export function updateParty(state: SimState, events: SimEvent[]): void {
  const hero = heroOf(state);
  if (hero && state.step % MANAGE_BEAT === 0 && heroAutonomous(state, hero)) {
    heroManages(state, hero, events);
  }
  updateCompanions(state, events);
}
