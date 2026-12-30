// The voice without a host (plan.md 8a, "Host death"). When the host
// dies and someone is left, the voice takes a shock and drifts. While
// adrift the player may leap into a living companion in reach; if the
// window runs out, the voice goes dormant (RESCUE-3). Replaces the
// instant takeover that sim/companions.ts promoteNext used to do.
import {
  ADRIFT_WINDOW_STEPS, LEAP_FAIL_COST_STEPS, XP_LEAP, adriftLeft, leapChance,
  oddsTag, shockXp,
} from "../rules/adrift.ts";
import { levelAt } from "../rules/parasite.ts";
import { DOG_LIFEBOAT_STEPS } from "../rules/dog-host.ts";
import { promoteActor } from "./companions.ts";
import { dogHolds, dogOrigin, intoDog, leaveDog, loseDog } from "./dog-host.ts";
import { enterDormant, updateDormant } from "./dormant.ts";
import type { SimEvent } from "./events.ts";
import { enterHost, takeTaint } from "./host-change.ts";
import { leapIntoCarrier } from "./infection.ts";
import { residueLeapFactor } from "../rules/residue.ts";
import { residueOf } from "./host-residue.ts";
import { earnXp } from "./parasite.ts";
import { nextFloat } from "./rng.ts";
import type { ActorId, ActorState, SimState } from "./state.ts";
import { hostOf, hostOthers } from "./colony-roster.ts";
import { findActor } from "./state.ts";
import { perksAt } from "../rules/parasite.ts";

export interface LeapCandidate {
  actor: ActorState;
  distance: number;
  chance: number;
  tag: string;
}

// A host who knew the voice and took it as a friend (an Ally) lets
// go willingly: no shock, better odds (plan.md 8a, "Willing hand-over").
// Read from the fallen host, who stays at the front until someone is
// promoted, so no extra state is saved.
export function isHandOver(fallen: ActorState): boolean {
  return fallen.mind.path === "ally";
}

// Odds of the voice leaping from `from` into `actor`, 0 out of reach.
// Shared with expulsion (sim/expel.ts), which leaves from a live host.
export function leapOdds(state: SimState, from: { x: number; y: number }, actor: ActorState, handOver: boolean): number {
  // E-2: residue makes a former host harder to re-enter.
  const residue = residueOf(actor);
  return leapChance({
    level: state.parasite.level,
    distance: Math.hypot(actor.x - from.x, actor.y - from.y),
    bond: actor.rel.bond,
    stats: actor.stats,
    asleep: actor.asleep,
    injured: actor.injury > 0,
    exhausted: actor.needs.energy < 20,
    mood: actor.mood,
    strain: actor.mind.strain,
    handOver,
  }) * (residue ? residueLeapFactor(residue.strength) : 1);
}

// Living companions the voice can reach from where the host fell.
export function leapCandidates(state: SimState): LeapCandidate[] {
  const fallen = hostOf(state);
  if (!fallen || !fallen.dead) return [];
  const out: LeapCandidate[] = [];
  // Riding in the dog, the voice reaches from where he stands.
  const origin = dogOrigin(state) ?? fallen;
  for (const actor of hostOthers(state)) {
    const chance = leapOdds(state, origin, actor, isHandOver(fallen));
    if (chance > 0) {
      out.push({ actor, distance: Math.hypot(actor.x - origin.x, actor.y - origin.y), chance, tag: oddsTag(chance) });
    }
  }
  return out;
}

// Steps the voice may stay adrift: the short window, or a game day
// while it rides in the dog (plan.md 8c, Animal host).
const windowOf = (state: SimState): number =>
  state.parasite.dog.inside ? DOG_LIFEBOAT_STEPS : ADRIFT_WINDOW_STEPS;

// Runs every step, after the world has moved. The host is dead and
// someone lives: shock and drift. Already adrift: fade at the end of
// the window. Nobody left is the ordinary ending (sim/escape.ts).
export function updateAdrift(state: SimState, events: SimEvent[]): void {
  if (state.parasite.adrift?.dormant) { updateDormant(state, events); return; }
  const fallen = hostOf(state);
  if (!fallen || !fallen.dead || hostOthers(state).length === 0) return;
  const parasite = state.parasite;
  if (!parasite.adrift) {
    // A carrier is a ready host: the voice moves at once, no window.
    if (leapIntoCarrier(state, fallen, isHandOver(fallen), events)) return;
    takeTaint(state, fallen);
    const handOver = isHandOver(fallen);
    if (!handOver) {
      parasite.xp = shockXp(parasite.xp, parasite.level);
      parasite.level = levelAt(parasite.xp);
    }
    parasite.adrift = { sinceStep: state.step };
    if (intoDog(state, fallen, events)) return; // a dog who holds the thread is a lifeboat
    events.push({ type: "note", actor: fallen.id, text: handOver
      ? `${fallen.name} lets the voice go with his last breath. It can choose who is next.`
      : `${fallen.name} is gone. The voice is adrift and must find another head.` });
    return;
  }
  if (parasite.dog.inside && !dogHolds(state)) {
    loseDog(state, fallen, events);
    return;
  }
  if (state.step - parasite.adrift.sinceStep >= windowOf(state)) {
    enterDormant(state, events); // the window ran out: it waits in the ground, the tale goes on
  }
}

// Try to leap into a companion. Returns a reason when it cannot be
// tried at all; a roll that fails is not a refusal, it costs time.
export function applyLeap(state: SimState, targetId: ActorId, events: SimEvent[]): string | null {
  const parasite = state.parasite;
  if (!parasite.adrift) return "the voice has a host";
  if (parasite.adrift.dormant) return "the voice sleeps in the ground";
  // The window binds the leap itself, not just the per-step
  // update: past it the voice has thinned into the ground, so
  // a burst of same-step leap commands cannot roll past the
  // end of the window (validate-2).
  if (state.step - parasite.adrift.sinceStep >= windowOf(state)) {
    enterDormant(state, events);
    return "the voice has thinned into the ground";
  }
  const target = findActor(state, targetId);
  if (!target) return `unknown actor ${String(targetId)}`;
  const candidate = leapCandidates(state).find((c) => c.actor === target);
  if (!candidate) return "out of reach";
  if (nextFloat(state) < candidate.chance) {
    const fallen = hostOf(state); // the fallen host, wherever they stand
    promoteActor(state, target, events);
    if (fallen) enterHost(state, target, fallen, isHandOver(fallen), events);
    parasite.adrift = null;
    leaveDog(state);
    parasite.hosts += 1;
    earnXp(state, XP_LEAP, events);
    events.push({ type: "note", actor: target.id, text: `The voice settles into ${target.name}.` });
    return null;
  }
  // A miss burns time off the window. Kept at 0 or more: a saved
  // sinceStep below 0 would read as not adrift.
  parasite.adrift.sinceStep = Math.max(0, parasite.adrift.sinceStep - LEAP_FAIL_COST_STEPS);
  events.push({ type: "note", actor: target.id,
    text: `${target.name} does not take the voice. It thins.` });
  return null;
}

// Steps left in the window, or null when not adrift.
export function adriftStepsLeft(state: SimState): number | null {
  const adrift = state.parasite.adrift;
  return adrift ? adriftLeft(adrift.sinceStep, state.step, windowOf(state)) : null;
}

// Re-exported so callers need only this module for the leap range.
export const leapRangeOf = (state: SimState): number => perksAt(state.parasite.level).leapRange;
