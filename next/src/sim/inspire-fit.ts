// How much a thought feels like his own idea (plan.md section 4),
// 0..1. Kept simple for P2: need relevance only. Plan alignment,
// skill and trait affinity and novelty come with later phases.
// Pure: same state, same answer; no RNG.

import { clamp } from "../rules/bonds.ts";
import type { NudgeAct } from "../rules/mind.ts";
import type { NeedName } from "../rules/needs.ts";
import { LOW, NEED_NAMES } from "../rules/needs.ts";
import type { ActorState, SimState } from "./state.ts";
import { findEntity } from "./state.ts";
import { craftAction, useAction } from "./validate.ts";

// Which need an action eases.
const ACTION_NEED: Readonly<Record<string, NeedName>> = {
  eat: "hunger", cook: "hunger", forage: "hunger", hunt: "hunger", fish: "hunger",
  drink: "thirst", fill: "thirst", boil: "thirst",
  fire: "warmth", light: "warmth", firepit: "warmth", shelter: "warmth", hut: "warmth",
};

// Which need a thing eases when he is sent to it with no action named
// (matched on its kind or species, loosely).
const KIND_NEED: ReadonlyArray<readonly [string, NeedName]> = [
  ["berry", "hunger"], ["bush", "hunger"], ["fruit", "hunger"], ["animal", "hunger"],
  ["water", "thirst"], ["spring", "thirst"], ["stream", "thirst"], ["pond", "thirst"],
  ["fire", "warmth"], ["hearth", "warmth"],
];

// Needs a nudge would ease.
export function easesNeeds(state: SimState, act: NudgeAct): NeedName[] {
  const named = (action: string | null | undefined): NeedName[] => {
    const need = action ? ACTION_NEED[action] : undefined;
    return need ? [need] : [];
  };
  switch (act.t) {
    case "use": return named(useAction(act.item)?.action);
    case "make": return named(craftAction(act.recipe)?.action);
    case "do": {
      if (act.action) return named(act.action);
      const entity = findEntity(state, act.target);
      if (!entity) return [];
      const label = `${entity.kind} ${entity.species ?? ""}`;
      const hit = KIND_NEED.find(([word]) => label.includes(word));
      return hit ? [hit[1]] : [];
    }
    default: return [];
  }
}

// Needs below a threshold, worst first.
export function lowNeeds(actor: ActorState, below: number): NeedName[] {
  return NEED_NAMES.filter((need) => actor.needs[need] < below)
    .sort((a, b) => actor.needs[a] - actor.needs[b]);
}

// A pressing need (under LOW) the nudge does not touch beats the
// thought: no cost, no suspicion (plan.md section 2, "override").
export function overridden(state: SimState, actor: ActorState, act: NudgeAct): boolean {
  const pressing = lowNeeds(actor, LOW);
  if (pressing.length === 0) return false;
  const eases = easesNeeds(state, act);
  return !pressing.some((need) => eases.includes(need));
}

export function inspireFit(state: SimState, actor: ActorState, act: NudgeAct): number {
  const eases = easesNeeds(state, act);
  // Meeting a castaway is an ordinary kindness, so it sits well to start with.
  let fit = act.t === "invite" ? 0.75 : 0.5;
  // Easing a need he feels: up to +0.4 as it empties.
  for (const need of eases) fit += clamp((60 - actor.needs[need]) / 60, 0, 1) * 0.4;
  // A thought that ignores a need already nagging him sits badly.
  const worry = lowNeeds(actor, 35).filter((need) => !eases.includes(need));
  fit -= worry.length * 0.15;
  return clamp(fit, 0, 1);
}
