// What happens to the voice when it changes host (plan.md 8a, "Taint"
// and "Mutiny"). Shared by every way of moving: the adrift leap, an
// expulsion and a mutiny. The pure numbers live in rules/taint.ts.
import { XP_LEAP } from "../rules/adrift.ts";
import { raiseResidue, startMind } from "../rules/mind.ts";
import { absorbTaint, taintResidue } from "../rules/taint.ts";
import type { SimEvent } from "./events.ts";
import { earnXp } from "./parasite.ts";
import type { ActorState, SimState } from "./state.ts";

// The voice is leaving `from`: what he was worn down to stays with it.
export function takeTaint(state: SimState, from: ActorState): void {
  absorbTaint(state.parasite.taint, from.mind.discovery);
}

// The voice settles into `to`: a fresh mind, with the residue floor
// the taint leaves behind.
export function enterHost(state: SimState, to: ActorState): void {
  to.mind = startMind();
  raiseResidue(to.mind, taintResidue(state.parasite.taint));
}

// A mutiny: the voice follows the new leader. A free forced leap, so
// no shock and no adrift window. Must run after the leaders swapped
// places, because xp is earned on whoever stands at the front. Does
// nothing when the old leader was already dead or the voice adrift.
export function followVoice(
  state: SimState, from: ActorState, to: ActorState, events: SimEvent[],
): void {
  if (from.dead || state.parasite.adrift) return;
  takeTaint(state, from);
  from.mind = startMind();
  enterHost(state, to);
  state.parasite.hosts += 1;
  earnXp(state, XP_LEAP, events);
  events.push({ type: "note", actor: to.id, text: `The voice follows ${to.name}.` });
}
