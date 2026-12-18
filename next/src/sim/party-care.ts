// Party care (todo #9): conduct drifts with how the hero looks
// after the party day to day, not only with explicit orders. At
// dawn: companions left starving while the hero is fine is a
// selfish day; a party that is all well supplied and kept close
// is a good one. Small, once a day, and judged by the same
// conduct events as everything else (so necessity still excuses).

import { CAMP_RANGE } from "../rules/companions.ts";
import { STEPS_PER_DAY } from "../rules/time-scale.ts";
import type { SimEvent } from "./events.ts";
import { recordConduct } from "./relations.ts";
import type { ActorState, SimState } from "./state.ts";
import { heroOf, livingParty } from "./state.ts";

export const NEGLECT_NEED = 30; // a companion this low is going without
export const WELL_NEED = 60; // everyone at least this well is cared for
export const HERO_FINE_NEED = 50; // the hero was not in want himself

const worstNeed = (actor: ActorState): number =>
  Math.min(actor.needs.hunger, actor.needs.thirst);

export function updatePartyCare(state: SimState, events: SimEvent[]): void {
  if (state.step === 0 || state.step % STEPS_PER_DAY !== 0) return;
  const hero = heroOf(state);
  if (!hero || hero.dead) return;
  const crew = livingParty(state).filter((c) => c !== hero);
  if (!crew.length) return;
  const heroNeed = worstNeed(hero);
  const neglected = crew.filter((c) => worstNeed(c) < NEGLECT_NEED);
  if (neglected.length) {
    if (heroNeed < HERO_FINE_NEED) return;
    recordConduct(state, "feedSelfFirst", {
      targets: neglected, heroNeed,
      compNeed: Math.min(...neglected.map(worstNeed)),
    }, events);
    return;
  }
  const near = crew.filter(
    (c) => Math.abs(c.x - hero.x) + Math.abs(c.y - hero.y) <= CAMP_RANGE);
  if (near.length && crew.every((c) => worstNeed(c) >= WELL_NEED)) {
    recordConduct(state, "restCompanionFirst", { targets: near }, events);
  }
}
