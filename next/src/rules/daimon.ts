// The daimon in new play (plan.md section 7, RW-4). Leaf module: numbers
// and pure formulas only. Strain lives on the host's mind; hold lives here.
import { STEPS_PER_DAY, STEPS_PER_OLD_TICK, STEP_HZ } from "./time-scale.ts";

const seconds = (s: number): number => Math.round(s * STEP_HZ);
const hours = (h: number): number => Math.round(h * STEPS_PER_OLD_TICK);

export const HOLD_START = 10;
export const HOLD_FLOOR = 5;
export const HOLD_MAX = 100;
export const HOLD_IDLE_PER_HOUR = 0.25;
export const HOLD_SLEEP = 8;
export const SAFE_SLEEP = hours(4);

export type OfferKind = "strength" | "sight" | "flight" | "endure" | "knowing" | "tongue";
// Small and large offers (plan.md, "Two gauges").
export const SMALL_COST = { hold: 6, strain: 8 };
export const LARGE_COST = { hold: 12, strain: 20 };
export const offerCost = (kind: OfferKind): { hold: number; strain: number } =>
  kind === "endure" || kind === "knowing" || kind === "tongue" ? LARGE_COST : SMALL_COST;
// The daimon level that unlocks each offer.
export const OFFER_LEVEL: Readonly<Record<OfferKind, number>> = { strength: 1, sight: 1, flight: 2, endure: 2, knowing: 3, tongue: 4 };
export const OFFER_XP = 6;
export const OFFER_RING = seconds(6);
export const OFFER_GAP = hours(3);
// How long the timed gifts last. Endure and Knowing are not timed boosts.
export type BoostKind = "strength" | "sight" | "flight" | "tongue";
export const BOOST_STEPS: Readonly<Record<BoostKind, number>> = {
  strength: seconds(30), sight: seconds(60), flight: seconds(10), tongue: seconds(30),
};
export const TALK_RANGE = 4; // tiles within which he can talk
export const TONGUE_NOTICED = 1 / 3; // chance the one won over senses it
export const FLIGHT_SPEED = 4; // tiles a second, at no cost in energy
export const ENDURE_STEPS = hours(2);
export type SparedNeed = "hunger" | "thirst" | "energy" | "warmth";
export const STRENGTH_FACTOR = 2; // damage and speed of work
export const REFUSALS_TO_QUIET = 3;
export const QUIET_STEPS = STEPS_PER_DAY;
export const URGENT_HP_SHARE = 0.3;

// Takeovers (plan.md, "Takeover"): of the legs, of the senses, of the words.
export type ActionSlip = "drift" | "well" | "help" | "eat" | "gate"; // eat/gate: colony takeover (C-4)
export type FeelingSlip = "sly" | "warm" | "rot";
export type ThoughtSlip = "words" | "landmark";
export type SlipKind = ActionSlip | FeelingSlip | ThoughtSlip;
export const FEELINGS: readonly FeelingSlip[] = ["sly", "warm", "rot"];
export const isFeeling = (kind: SlipKind): kind is FeelingSlip => (FEELINGS as readonly string[]).includes(kind);
export const isThought = (kind: SlipKind): kind is ThoughtSlip => kind === "words" || kind === "landmark";
export const isActionSlip = (kind: SlipKind): kind is ActionSlip => !isFeeling(kind) && !isThought(kind);
export const FEELING_LENGTH = { shortest: seconds(20), longest: seconds(40) };
export const WORDS_LENGTH = seconds(20);
export const COMFORT_STEPS = seconds(5); // by a fire or a friend a feeling fades by itself
export const RESIST_HOLD = -4;
export const RESIST_STRAIN = 15;
export const WARN_STEPS = seconds(1.5); // at least 1 s of warning (fairness 1)
export const STOP_HP_SHARE = 0.25; // a takeover ends here (fairness 4)
export const SAFE_DAYS = 2; // never in the first two days
export const DRIFT_ANGLE = Math.PI * 0.4;
export const HELP_PACE = 1.3;
export const PREDATOR_BERTH = 3; // tiles it keeps from a predator
export const FIRE_BERTH = 0.8;

export interface SlipBand { longest: number; gap: number }

// Under hold 25 there are only offers; to 49 only feelings (longest is the
// longest slip of the legs, 0 for none).
export function slipBand(hold: number): SlipBand | null {
  if (hold >= 75) return { longest: seconds(8), gap: hours(3) };
  if (hold >= 50) return { longest: seconds(3), gap: hours(6) };
  if (hold >= 25) return { longest: 0, gap: hours(12) };
  return null;
}
export const SHORTEST_SLIP = seconds(2);

// Seconds of holding resist: 1 at hold 25, 4 at hold 100; a fire or friend helps.
export function resistSteps(hold: number, helped: boolean): number {
  const t = Math.min(1, Math.max(0, (hold - 25) / 75));
  return seconds((1 + 3 * t) * (helped ? 0.7 : 1));
}

// Chance per game hour, from how many troubles press on him.
export function slipChance(hold: number, troubles: number): number {
  return troubles <= 0 ? 0 : Math.min(0.6, (hold / 100) * 0.2 * troubles);
}

// Friends, witnesses and the breaking point (sections 7 and 8).
export const FRIEND_BOND = 60;
export const FRIEND_HOLD = 2;
export const FRIEND_STRAIN = 5;
export const FRIEND_PER_DAY = 3;
export const SIGHT_RANGE = 5; // a companion this near sees a takeover
export const SIGNS_ASK = 3;
export const SIGNS_DISTANCE = 5;
export const ASK_STEPS = seconds(20);
export const TOLD_FACTOR = 0.5; // resisting is 50% faster beside one who knows
export const BREAK_WARN = seconds(4);
export const BREAK_HOLD = 70;

// Its own wants (plan.md, "Its own wants") and the rite at the well.
export type WantKind = "cave" | "hoard" | "shun" | "build";
export interface Want { kind: WantKind; until: number; who?: number; had?: number; broken?: boolean }
export const WANT_XP = 15;
export const WANT_HOLD = 10;
export const WANT_STEPS = 2 * STEPS_PER_DAY; // time to answer
export const WANT_GAP_DAYS = { min: 3, spread: 3 }; // every 3 to 5 days
export const WANT_REACH = 3; // tiles that count as being at the cave
export const SPITE_STEPS = STEPS_PER_DAY;
export const SPITE_STRAIN = 1.5; // offers strain him more after a refusal
export const RITE_HOLD = 20;
export const RITE_STRAIN = 10;
export const RITE_FOOD = 2;
export const RITE_DAYS = 7;
export const RITE_REACH = 2;

export type DaimonAnswer = "truth" | "lie" | "silence";
// signs: odd things seen (fades daily). mundane/uncanny: E-2
// belief counters (rules/belief.ts); absent in old saves.
export interface Witness {
  signs: number; told?: boolean;
  mundane?: number; uncanny?: number; gossipDay?: number;
}

export interface Daimon {
  hold: number; // 0..100; strain is on the host's mind
  offer?: { kind: OfferKind; until: number; loud?: boolean };
  offerAt?: number; // no new offer before this step
  urgentDay?: number; // the day the wait was last broken
  refused?: number; // offers let pass in a row
  quietUntil?: number;
  boost?: { kind: BoostKind; until: number };
  spare?: { need: SparedNeed; until: number }; // Endure: an empty need does no harm
  want?: Want;
  wantAt?: number; // no new want before this step
  freeOffer?: boolean; // a fulfilled want pays for the next offer
  spiteUntil?: number; // a refused want is still resented
  riteDay?: number; // the day of the last rite
  slip?: { kind: SlipKind; start: number; until: number; ring: number; turn: -1 | 1 };
  slipAt?: number; // no new slip before this step
  resisting?: boolean;
  slept?: number; // steps of the current sleep
  seen?: Record<string, Witness>; // by companion id
  seenDay?: number; // the day signs last faded
  asking?: { who: number; until: number };
  friendDay?: number;
  friendCount?: number;
  breakAt?: number; // the night it is about to take
  night?: string; // what it did with the night, until morning
}
