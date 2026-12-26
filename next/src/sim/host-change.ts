// What happens to the voice when it changes host (plan.md 8a, "Taint"
// and "Mutiny"). Shared by every way of moving: the adrift leap, an
// expulsion and a mutiny. The pure numbers live in rules/taint.ts.
import { XP_LEAP } from "../rules/adrift.ts";
import { rebirth } from "../rules/branches.ts";
import { raiseResidue, startMind } from "../rules/mind.ts";
import { absorbTaint, taintResidue } from "../rules/taint.ts";
import { applyEchoes } from "./echoes.ts";
import { inheritEchoFood } from "./echo-use.ts";
import { dropBeside } from "./drop.ts";
import { countGeneration } from "./era.ts";
import type { SimEvent } from "./events.ts";
import { earnXp } from "./parasite.ts";
import type { ActorState, SimState } from "./state.ts";

// What the dead host carried stays where he fell (plan.md section 18).
function leaveItems(state: SimState, from: ActorState): void {
  for (const [item, count] of Object.entries(from.inv)) {
    if (!count) continue;
    const batches = from.stacks.filter((s) => s.item === item);
    if (!dropBeside(state, from, item, count, batches.length ? batches : undefined)) continue;
    delete from.inv[item];
    from.stacks = from.stacks.filter((s) => s.item !== item);
  }
}

// The voice is leaving `from`: what he was worn down to stays with it.
export function takeTaint(state: SimState, from: ActorState): void {
  absorbTaint(state.parasite.taint, from.mind.discovery);
}

// The voice settles into `to`: a fresh mind, with the residue floor
// the taint leaves behind, and an echo of the old host's skills (a
// willing hand-over doubles it, plan.md 8c).
export function enterHost(
  state: SimState, to: ActorState, from: ActorState, handOver: boolean, events: SimEvent[],
  slept = 0, // years the voice lay dormant first (ERA-3)
): void {
  if (state.newPlay && from.dead) leaveItems(state, from);
  countGeneration(state, from, events, slept); // a host lost to death: a generation, and years pass (ERA)
  to.mind = startMind();
  delete state.daimon; // a new host starts at hold 10, strain 0
  delete from.growth; // perks are lost with the host
  delete to.growth;
  raiseResidue(to.mind, taintResidue(state.parasite.taint));
  applyEchoes(state, from, to, handOver, events);
  inheritEchoFood(state, to); // half of what the voice learned about food (ECHOES-2)
  rebirth(state.parasite.branches); // a new body: one picked path may change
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
  enterHost(state, to, from, false, events);
  state.parasite.hosts += 1;
  earnXp(state, XP_LEAP, events);
  events.push({ type: "note", actor: to.id, text: `The voice follows ${to.name}.` });
}
