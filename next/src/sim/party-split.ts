// Work split (todo #15): jobs fall into need classes (food, wood,
// water, stones). When someone else in the party already holds a
// class, taking it too scores lower, so a short party spreads over
// its needs instead of everyone piling onto the top job. Pure
// reading of state; the hero's delegation lives in hero-manage.ts.

import type { ActorState, SimState } from "./state.ts";
import { livingParty } from "./state.ts";

export type NeedClass = "food" | "wood" | "water" | "stones";

export const CLASS_OF: Readonly<Record<string, NeedClass>> = {
  forage: "food", fish: "food", hunt: "food",
  chop: "wood", fill: "water", boil: "water", gather: "stones",
};

// Score taken off a job per other holder of its class.
export const SPREAD_PENALTY = 25;

const heldAct = (actor: ActorState): string =>
  actor.task?.act ?? actor.action?.actionId ?? "";

// Party members (not `actor`) currently on a job of this class.
export function holdersOf(
  state: SimState, actor: ActorState | null, cls: NeedClass,
): number {
  return livingParty(state)
    .filter((o) => o !== actor && CLASS_OF[heldAct(o)] === cls).length;
}
