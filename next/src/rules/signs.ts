// Signs (plan.md 8c): the voice moves the world instead of the host.
// A bird flushes from a bush, a fish splashes, a branch falls, tracks
// show up. It costs focus and no strain; suspicion grows only if the
// voice repeats it or a companion sees it at an odd moment. Only real
// things within range of the host, with a cooldown. Leaf: numbers and
// strings in, answers out; the sim owns the effect.
import { ticksToSteps } from "./time-scale.ts";

export const SIGN_FOCUS = 15; // focus a sign costs
export const SIGN_RANGE = 10; // tiles from the host
export const SIGN_COOLDOWN_STEPS = ticksToSteps(1); // one game hour between signs
export const SIGN_REPEAT_STEPS = ticksToSteps(6); // a second sign inside this window looks odd
export const SIGN_REPEAT_SUSPICION = 3;
export const SIGN_WITNESS_SUSPICION = 2; // a companion awake and near, at night
export const SIGN_WITNESS_RANGE = 8;
export const SIGN_LAG_STEPS = 60; // the host turns toward it a moment later
export const SIGN_FADE_STEPS = 600; // if he never gets round to it, it fades

// What each kind of thing does when the voice stirs it.
const FLAVOUR: Readonly<Record<string, string>> = {
  bush: "A bird bursts out of the bushes.",
  water: "A fish splashes in the shallows.",
  animal: "Fresh tracks show in the dirt.",
  tree: "A branch cracks and falls.",
  rocks: "A loose stone clatters down.",
};

export function signable(kind: string): boolean {
  return Object.prototype.hasOwnProperty.call(FLAVOUR, kind);
}

export function signFlavour(kind: string): string {
  return FLAVOUR[kind] ?? "Something stirs.";
}

export interface SignAsk {
  kind: string; // what the thing is
  distance: number; // tiles from the host
  focus: number; // what the voice holds
  cost?: number; // what the sign costs, SIGN_FOCUS when left out
  sinceLast: number | null; // steps since the last sign, null if none yet
}

// Why a sign cannot be made right now, or null when it can.
export function signRefusal(ask: SignAsk): string | null {
  if (!signable(ask.kind)) return "there is nothing there the voice can stir";
  if (!Number.isFinite(ask.distance) || ask.distance > SIGN_RANGE) return "it is too far from him";
  if (ask.sinceLast !== null && ask.sinceLast < SIGN_COOLDOWN_STEPS) return "the voice needs a moment";
  if (!(ask.focus >= (ask.cost ?? SIGN_FOCUS))) return "the voice has no focus to spare";
  return null;
}

// A second sign close behind the first looks odd.
export function signRepeats(sinceLast: number | null): boolean {
  return sinceLast !== null && sinceLast < SIGN_REPEAT_STEPS;
}
