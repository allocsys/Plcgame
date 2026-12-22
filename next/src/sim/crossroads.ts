// Opens and closes the storm crossroads (rules/crossroads.ts). While it
// is live the host leaves the firewood alone (threats.ts). No RNG.
import { STORM_WOOD_PER_HEAD, stormAt, stormWarningStarts } from "../rules/threats.ts";
import { dayAtStep } from "../rules/time-scale.ts";
import type { NudgeAct } from "../rules/mind.ts";
import type { SimEvent } from "./events.ts";
import { countOf } from "./inventory.ts";
import type { ActorState, SimState } from "./state.ts";
import { livingParty } from "./state.ts";

export const LEAN_NOTE = "A storm is gathering, but he means to leave the wood and go his own way.";
export const SHORT_NOTE = "The storm has passed. He had laid in too little wood.";

const shortOfWood = (state: SimState): boolean => {
  const party = livingParty(state);
  return party.reduce((n, a) => n + countOf(a, "wood"), 0) < party.length * STORM_WOOD_PER_HEAD;
};

export function updateCrossroads(state: SimState, events: SimEvent[]): void {
  const cross = state.parasite.crossroads;
  const host = state.actors[0];
  if (!host || host.dead || state.parasite.adrift) {
    cross.live = false;
    return;
  }
  if (cross.live) {
    if (stormAt(state.seed, state.step) !== null) return;
    cross.live = false;
    if (shortOfWood(state)) events.push({ type: "note", actor: host.id, text: SHORT_NOTE });
    return;
  }
  const day = dayAtStep(state.step);
  if (day === cross.day || host.asleep || !stormWarningStarts(state.seed, state.step)) return;
  if (!shortOfWood(state)) return;
  cross.day = day;
  cross.live = true;
  events.push({ type: "note", actor: host.id, text: LEAN_NOTE });
}

// True when this thought would turn him: chop a tree while he leans away.
export function turnsHim(state: SimState, actor: ActorState, act: NudgeAct): boolean {
  if (!state.parasite.crossroads.live || actor.id !== state.actors[0]?.id || act.t !== "do") return false;
  const target = state.entities.find((e) => e.id === act.target);
  return target?.kind === "tree" && (act.action === null || act.action === "chop");
}
