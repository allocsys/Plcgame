// The hive link in the sim (plan.md 8c, P7f-2). Once a game hour the
// living carriers share strain (rules/hive.ts), and if one of them is
// pushed too hard every host takes a little suspicion. pooledWith tells
// a nudge how many other hosts were just given the same kind of thought.
// No RNG and no saved state: the pool reads each mind's recent nudges.
import { effectsOf } from "../rules/branches.ts";
import { isCarrier } from "../rules/infection.ts";
import { HIVE_MIN_LINKED, HIVE_SHARE, POOL_WINDOW_STEPS, STRESS_LEAK, evenStrain, stressed } from "../rules/hive.ts";
import { addStrain, addSuspicion } from "../rules/mind.ts";
import { STEPS_PER_OLD_TICK } from "../rules/time-scale.ts";
import type { ActorState, SimState } from "./state.ts";

// The living carriers, in party order.
export function linkedCarriers(state: SimState): ActorState[] {
  return state.actors.slice(1).filter((a) => !a.dead && isCarrier(a.mind.infection));
}

// Every living host the voice speaks through: the host and his carriers.
function hosts(state: SimState): ActorState[] {
  const host = state.actors[0];
  return host && !host.dead ? [host, ...linkedCarriers(state)] : [];
}

export function updateHive(state: SimState): void {
  if (state.step === 0 || state.step % STEPS_PER_OLD_TICK !== 0) return;
  if (!state.actors[0] || state.actors[0].dead || state.parasite.adrift) return;
  const carriers = linkedCarriers(state);
  if (carriers.length < HIVE_MIN_LINKED) return;
  const share = Math.min(1, HIVE_SHARE * effectsOf(state.parasite.branches, state.parasite.level).hive);
  const after = evenStrain(carriers.map((a) => a.mind.strain), share);
  carriers.forEach((actor, i) => addStrain(actor.mind, (after[i] ?? actor.mind.strain) - actor.mind.strain));
  if (carriers.some((a) => stressed(a.mind.strain))) {
    for (const actor of hosts(state)) addSuspicion(actor.mind, STRESS_LEAK);
  }
}

// How many other hosts were given this kind of thought inside the pool
// window. The nudged host himself never counts.
export function pooledWith(state: SimState, actor: ActorState, kind: string): number {
  return hosts(state).filter((other) => other !== actor && other.mind.recent.some((r) =>
    r.kind === kind && r.step <= state.step && state.step - r.step < POOL_WINDOW_STEPS)).length;
}
