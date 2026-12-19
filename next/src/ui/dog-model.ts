// The dog errand picker and the lifeboat cue (plan.md 8c, "Animal host",
// P7f-3): a carrier dog can be sent to a thing and points at what he
// finds. While the voice rides in him (the host fell) he is the only
// way it can act. Mirrors applyDogErrand in sim/dog-host.ts (it never
// decides: the sim re-validates the command). Pure: state in, plain data out.
import { DOG_ERRAND_COOLDOWN_STEPS, DOG_ERRAND_FOCUS, DOG_ERRAND_RANGE } from "../rules/dog-host.ts";
import { isCarrier } from "../rules/infection.ts";
import type { Command } from "../sim/commands.ts";
import { dogEntity } from "../sim/effects-gear.ts";
import type { SimState } from "../sim/state.ts";
import { thingsNear } from "./near-things.ts";

export const DOG_LIST_MAX = 3;

export interface DogErrandOption {
  id: number;
  label: string; // what he would be sent to
  command: Command;
}

export interface DogModel {
  visible: boolean; // a tamed dog with the thread at least seeded in him
  name: string;
  carrier: boolean; // the thread has taken: he hears the voice
  inside: boolean; // the voice rides in him
  away: boolean; // already on an errand
  cost: number; // focus an errand costs
  reason: string | null; // why no errand can be sent now
  options: DogErrandOption[]; // only for a carrier
}

const HIDDEN: DogModel = {
  visible: false, name: "", carrier: false, inside: false, away: false,
  cost: DOG_ERRAND_FOCUS, reason: null, options: [],
};

export function dogModel(state: SimState): DogModel {
  const dog = state.dog;
  const thread = state.parasite.dog;
  const entity = dogEntity(state);
  if (!entity || dog.state !== "tamed" || !(dog.hp > 0) || thread.inf.stage === "none") return HIDDEN;
  const carrier = isCarrier(thread.inf);
  const host = state.actors[0];
  const hostFree = !!host && !host.dead && !state.parasite.adrift;
  const sinceLast = thread.last === null ? null : state.step - thread.last;
  const reason = !carrier ? "the thread is still taking hold in him"
    : !thread.inside && !hostFree ? "the voice has no host"
    : thread.errand ? "he is already away"
    : sinceLast !== null && sinceLast < DOG_ERRAND_COOLDOWN_STEPS ? "he needs a rest"
    : !(state.parasite.focus >= DOG_ERRAND_FOCUS) ? "the voice has no focus to spare"
    : null;
  const from = thread.inside || !host ? entity : host;
  const options = carrier
    ? thingsNear(state, DOG_ERRAND_RANGE, DOG_LIST_MAX, from).map((n): DogErrandOption => ({
      id: n.id, label: n.label, command: { kind: "dogErrand", target: n.id },
    }))
    : [];
  return {
    visible: true, name: dog.name, carrier, inside: thread.inside, away: thread.errand !== null,
    cost: DOG_ERRAND_FOCUS, reason, options,
  };
}
