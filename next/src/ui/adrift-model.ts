// Host-pick sheet model (plan.md 8a, "Host death"): what the player
// sees while the voice is adrift. Pure read of sim state; odds show as
// tags, never numbers. The HUD only renders this and sends the
// `leap` command back.
import { HOUR_STEPS } from "../rules/discovery.ts";
import { adriftStepsLeft, leapCandidates } from "../sim/adrift.ts";
import type { LeapCandidate } from "../sim/adrift.ts";
import type { ActorId, ActorState, SimState } from "../sim/state.ts";
import { companionsOf, heroOf } from "../sim/state.ts";
import { dogModel } from "./dog-model.ts";
import type { DogModel } from "./dog-model.ts";

export interface AdriftOption {
  id: ActorId;
  name: string;
  ok: boolean; // false: out of reach, greyed
  odds: string | null; // tag, or null when out of reach
  note: string; // how far, and anything that helps or hurts
}

export interface AdriftModel {
  title: string;
  line: string;
  hoursLeft: number | null; // game hours before the voice goes dormant, null once it is
  options: AdriftOption[];
  // The voice rides in the dog (a lifeboat): he can still run errands.
  lifeboat: DogModel | null;
}

// Short words for what makes a host easier to enter.
function condition(actor: ActorState): string[] {
  const out: string[] = [];
  if (actor.asleep) out.push("asleep");
  if (actor.injury > 0) out.push("hurt");
  if (actor.needs.energy < 20) out.push("worn out");
  return out;
}

function optionFor(actor: ActorState, reach: LeapCandidate | undefined): AdriftOption {
  if (!reach) {
    return { id: actor.id, name: actor.name, ok: false, odds: null, note: "out of reach" };
  }
  const tiles = Math.max(1, Math.round(reach.distance));
  const note = [`${tiles} ${tiles === 1 ? "tile" : "tiles"} away`, ...condition(actor)].join(", ");
  return { id: actor.id, name: actor.name, ok: true, odds: reach.tag, note };
}

// Null unless the voice is adrift and the tale is still running.
export function adriftModel(state: SimState): AdriftModel | null {
  const fallen = heroOf(state);
  if (!fallen || !fallen.dead || !state.parasite.adrift || state.escape.over) return null;
  if (state.parasite.adrift.dormant) {
    return {
      title: "The voice sleeps in the ground",
      line: `${fallen.name} is gone and no one is near. It wakes in the first person to come close to a place where daimones surface.`,
      hoursLeft: null, options: [], lifeboat: null,
    };
  }
  const left = adriftStepsLeft(state) ?? 0;
  const lifeboat = dogModel(state);
  const reach = new Map(leapCandidates(state).map((c) => [c.actor.id, c]));
  const options = companionsOf(state)
    .map((actor) => ({ option: optionFor(actor, reach.get(actor.id)),
      chance: reach.get(actor.id)?.chance ?? -1 }))
    .sort((a, b) => b.chance - a.chance)
    .map((entry) => entry.option);
  return {
    title: "The voice is adrift",
    line: `${fallen.name} is gone. Reach a living mind before the voice goes under. A miss costs time.`,
    hoursLeft: Math.ceil(left / HOUR_STEPS),
    options,
    lifeboat: state.parasite.dog.inside && lifeboat.visible ? lifeboat : null,
  };
}
