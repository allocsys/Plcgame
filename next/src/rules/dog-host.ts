// The dog as a host (plan.md 8c, "Animal host", P7f-3). A tamed dog can
// take the thread and become a scout: the voice sends him to a place or
// a thing and he points at what he finds, which the host reads as his
// own discovery. Only Go and Do errands: no Make, Use or revelations,
// and no suspicion or discovery. If the host dies with the dog holding
// the thread, the voice rides in the dog as a lifeboat: no short Adrift
// window, half xp, only errands, until a human head is reached again.
// A leaf: numbers and shapes in, answers out; sim/dog-host.ts mutates.
import { clamp } from "./bonds.ts";
import { CARRIER_MIN_LEVEL, INFECT_LEVEL_STEP, INFECT_MAX, cleanInfection, startInfection } from "./infection.ts";
import type { InfectionState } from "./infection.ts";
import { ticksToSteps } from "./time-scale.ts";

// ---- The thread takes in the dog ----
// The dog has no will to push back, so the roll is kinder than a
// person's. Contact and incubation are the same as for a companion
// (rules/infection.ts); his trust in the host stands in for the bond.
export const DOG_INFECT_BASE = 0.4;
export const DOG_MIN_LEVEL = CARRIER_MIN_LEVEL; // the voice must be strong enough to reach him

export function dogInfectChance(level: number): number {
  const up = Math.max(0, Math.floor(Number.isFinite(level) ? level : 1) - DOG_MIN_LEVEL);
  return clamp(DOG_INFECT_BASE + INFECT_LEVEL_STEP * up, 0, INFECT_MAX);
}

// ---- Errands ----
export const DOG_ERRAND_FOCUS = 6; // cheaper than a sign: he does the work
export const DOG_ERRAND_RANGE = 14; // tiles from the host (or from the dog, in the lifeboat)
export const DOG_ERRAND_COOLDOWN_STEPS = ticksToSteps(1); // one game hour between errands
export const DOG_ERRAND_MAX_STEPS = 600; // he gives up and points at what is near
export const DOG_ARRIVE = 1.6; // tiles: close enough to the spot
export const DOG_POINT_RANGE = 3; // tiles: what he can find from where he stopped
export const DOG_ERRAND_XP = 1; // for an errand that ends, halved in the lifeboat
export const DOG_XP_MULT = 0.5; // the voice grows slowly while it rides in the dog

// ---- The lifeboat ----
// Not the six-hour Adrift window: the dog carries the voice for a
// game day at most, so a run with no human to reach still ends.
export const DOG_LIFEBOAT_STEPS = ticksToSteps(24);

export interface DogErrand {
  x: number;
  y: number;
  target: number | null; // the entity he was sent to, if any
  since: number; // step he set off
}

export interface DogThread {
  inf: InfectionState; // none, seeded, carrier: same stages as a companion
  inside: boolean; // the voice rides in the dog (the host fell); needs parasite.adrift
  errand: DogErrand | null;
  last: number | null; // step the last errand began, null if never
}

export function startDogThread(): DogThread {
  return { inf: startInfection(), inside: false, errand: null, last: null };
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const finite = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);

function cleanErrand(value: unknown): DogErrand | null {
  if (!isRecord(value) || !finite(value.x) || !finite(value.y) || !finite(value.since) || value.since < 0) return null;
  const target = finite(value.target) && value.target >= 0 ? Math.floor(value.target) : null;
  return { x: value.x, y: value.y, target, since: Math.floor(value.since) };
}

// Save backfill: older saves have no dog thread. Junk drops. He can
// only hold the voice while it is adrift and he is a carrier.
export function cleanDogThread(value: unknown, adrift: boolean): DogThread {
  if (!isRecord(value)) return startDogThread();
  const inf = cleanInfection(value.inf);
  return {
    inf,
    inside: adrift && inf.stage === "carrier" && value.inside === true,
    errand: inf.stage === "carrier" ? cleanErrand(value.errand) : null,
    last: finite(value.last) && value.last >= 0 ? Math.floor(value.last) : null,
  };
}
