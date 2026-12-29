// Expulsion (plan.md 8a, "Other ways to change host"). A Hostile host
// who fasts to purge the voice may throw it out. It lands in the
// companion in reach with the best odds: a forced leap with no adrift
// window and no second roll, at the price of a bigger shock. The
// purged host stays in the party, cold toward it. Rules and numbers
// are in rules/expel.ts. One roll per ritual day, and none when
// nobody is in reach.

import { EXPEL_BOND, EXPEL_GRIEVANCE, EXPEL_LINE, expelChance, expelXp } from "../rules/expel.ts";
import { startMind } from "../rules/mind.ts";
import { levelAt } from "../rules/parasite.ts";
import { leapOdds } from "./adrift.ts";
import { promoteActor } from "./companions.ts";
import { COMPANION_SPEED } from "./constants.ts";
import type { SimEvent } from "./events.ts";
import { enterHost, takeTaint } from "./host-change.ts";
import { clearMovement } from "./movement.ts";
import { nextFloat } from "./rng.ts";
import type { ActorState, SimState } from "./state.ts";
import { hostOthers } from "./colony-roster.ts";

// The companion the voice would be thrown into: the best odds in
// reach, the earlier in the party on a tie. Null when nobody is near.
export function expelTarget(state: SimState, host: ActorState): ActorState | null {
  let best: ActorState | null = null;
  let bestOdds = 0;
  for (const actor of hostOthers(state)) {
    const odds = leapOdds(state, host, actor, false);
    if (odds > bestOdds) {
      best = actor;
      bestOdds = odds;
    }
  }
  return best;
}

// One ritual day's attempt. True when the voice was thrown out, so
// the caller must stop treating `host` as the controlled character.
export function tryExpel(state: SimState, host: ActorState, events: SimEvent[]): boolean {
  const target = expelTarget(state, host);
  if (!target) return false;
  const parasite = state.parasite;
  if (nextFloat(state) >= expelChance(host.stats, parasite.level)) return false;
  takeTaint(state, host);
  parasite.xp = expelXp(parasite.xp, parasite.level);
  parasite.level = levelAt(parasite.xp);
  parasite.hosts += 1;
  events.push({ type: "note", actor: host.id, text: EXPEL_LINE });
  promoteActor(state, target, events);
  enterHost(state, target, host, false, events);
  // He is one of the party now, clean of the voice and sore about it.
  host.kind = "companion";
  host.speed = COMPANION_SPEED;
  host.mind = startMind();
  host.task = null;
  host.queue = [];
  host.order = null;
  host.stance = "follow";
  host.counter = null;
  clearMovement(host);
  host.rel = {
    ...host.rel,
    bond: Math.min(host.rel.bond, EXPEL_BOND),
    grievance: Math.max(host.rel.grievance, EXPEL_GRIEVANCE),
  };
  events.push({ type: "note", actor: target.id, text: `The voice settles into ${target.name}.` });
  return true;
}
