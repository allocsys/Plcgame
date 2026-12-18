// Mutiny (S6-T1 part B), ported from engine/actors/extremes.js:
// at the lowest conduct a companion with supporters may take
// over the party instead of deserting — they become the
// controlled hero, conduct resets, relations re-read toward
// the new leader, and the old hero walks out or stays
// subordinate. Letting it go sends the mutineer and their
// supporters away together.

import { leading } from "../rules/bonds.ts";
import type { SimEvent } from "./events.ts";
import { followVoice } from "./host-change.ts";
import { personOf } from "./relations.ts";
import { nextFloat } from "./rng.ts";
import type { ActorState, SimState } from "./state.ts";
import { companionsOf, heroOf } from "./state.ts";

const note = (events: SimEvent[], actor: ActorState | null, text: string): void => {
  events.push({ type: "note", actor: actor?.id ?? null, text });
};

// Companions who would back the mutineer: aggrieved or cold,
// unless loyal and bonded to the hero (old mutinySupporters).
export function mutinySupporters(state: SimState, mutineer: ActorState): ActorState[] {
  return companionsOf(state).filter((a) => a !== mutineer &&
    (a.rel.grievance >= 35 || a.rel.bond < 35) &&
    !(a.traits.includes("loyal") && a.rel.bond >= 55));
}

// The mutiny lands: takeover when the mutineer can lead, has
// backers, or is proud; otherwise they desert with supporters.
// desertFn is crisis.ts desert (kept there to avoid a cycle).
export function landMutiny(state: SimState, mutineer: ActorState,
  events: SimEvent[],
  desertFn: (state: SimState, actor: ActorState, events: SimEvent[], why: string) => void,
): void {
  const hero = heroOf(state);
  const supporters = mutinySupporters(state, mutineer);
  const takeover = leading(personOf(mutineer)) >= 3.4 ||
    supporters.length > 0 || mutineer.traits.includes("proud");
  if (!takeover || !hero) {
    desertFn(state, mutineer, events, "gives up on your leadership and deserts");
    for (const s of supporters) {
      desertFn(state, s, events, `goes with ${mutineer.name}`);
    }
    return;
  }
  // The mutineer takes the party: actor order swaps, conduct
  // resets to neutral, rationing goes equal, and everyone
  // re-reads their relation toward the new leader.
  const hi = state.actors.indexOf(hero);
  const mi = state.actors.indexOf(mutineer);
  state.actors[hi] = mutineer;
  state.actors[mi] = hero;
  mutineer.kind = "hero";
  hero.kind = "companion";
  followVoice(state, hero, mutineer, events); // the voice goes with whoever leads
  state.conduct = { score: 50, masked: 0, exposures: state.conduct.exposures,
    pending: null, pendingFrom: null, policyDay: -1, owed: false };
  state.ration = "equal";
  for (const a of companionsOf(state)) {
    if (a === hero) continue;
    a.rel = { ...a.rel, grievance: Math.round(a.rel.grievance * 0.4),
      bond: Math.max(a.rel.bond, 45), respect: Math.max(a.rel.respect, 45) };
  }
  mutineer.rel = { ...mutineer.rel, grievance: 0 };
  const walks = (hero.traits.includes("proud") ||
    hero.traits.includes("stubborn") || hero.rel.bond < 20) &&
    nextFloat(state) < 0.5;
  events.push({ type: "tookOver", actor: mutineer.id, name: mutineer.name });
  note(events, mutineer,
    `${mutineer.name} takes charge of the party. "We do this my way now." ` +
    "You are the one taking orders.");
  if (walks) {
    desertFn(state, hero, events, "will not serve under the new leader and walks out");
  } else {
    hero.rel = { ...hero.rel, grievance: 45, bond: Math.min(hero.rel.bond, 35) };
    hero.stance = "follow";
    const player = state.players[0];
    if (player && !player.companionIds.includes(hero.id)) {
      player.companionIds.push(hero.id);
    }
    note(events, hero, `${hero.name} stays, subordinate and sore about it.`);
  }
  const player = state.players[0];
  if (player) {
    player.companionIds = player.companionIds.filter((id) => id !== mutineer.id);
  }
}
