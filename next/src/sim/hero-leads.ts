// Hero autonomy as a leader (todo #11): left alone, the hero does
// not only work solo, he looks after the party. When a companion
// beside him is going without and he has food or water to spare,
// he shares it, as far as the ration policy allows: equal shares
// and by-need help at once, hero-first only in a real emergency.
// Judged as conduct like any hand-fed meal. Pure: same state, same
// choice; no RNG.

import { HELP_RANGE } from "../rules/companions.ts";
import type { SimEvent } from "./events.ts";
import { dist } from "./party-ai.ts";
import { recordConduct, shareSuppliesWith } from "./relations.ts";
import type { ActorState, SimState } from "./state.ts";
import { livingParty } from "./state.ts";

export const SHARE_BELOW = 35; // a companion this low is in want
export const SHARE_BELOW_HERO_FIRST = 15; // hero-first: only if desperate

const worstNeed = (actor: ActorState): number =>
  Math.min(actor.needs.hunger, actor.needs.thirst);

// True when the hero handed something over this step.
export function heroTends(
  state: SimState, hero: ActorState, events: SimEvent[],
): boolean {
  const limit = state.ration === "heroFirst" ? SHARE_BELOW_HERO_FIRST : SHARE_BELOW;
  const needy = livingParty(state)
    .filter((c) => c !== hero && !c.asleep && dist(c, hero) <= HELP_RANGE &&
      worstNeed(c) < limit)
    .sort((a, b) => worstNeed(a) - worstNeed(b) || a.id - b.id);
  const target = needy[0];
  if (!target) return false;
  const gave = shareSuppliesWith(state, target, events, 1);
  if (!gave.food && !gave.water) return false;
  recordConduct(state, "feedCompanionFirst", { targets: [target] }, events);
  return true;
}
