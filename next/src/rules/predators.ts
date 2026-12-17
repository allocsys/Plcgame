// Night predators and the dog: numbers ported from the old engine
// (engine/actors/predators.js, dog.js; S3-T4, plan.md 12.14). The
// old game rolled an encounter per night tick; real time turns that
// into a hunter entity that notices, chases and gives up, with the
// old risk modifiers deciding how often it comes and the old
// fight/flee odds deciding a mauling. Damage is injury only, never
// direct HP: one night cannot kill a healthy castaway.
import { seeded } from "./weather.ts";

// Old PREDATORS: hunts from day 3, first at-risk night is sign only.
export const PREDATORS = {
  fromDay: 3,
  rough: 0.04, // per old tick in forest/swamp
  calm: 0.01, // per old tick on open ground
  shelter: 0.25,
  raw: 1.5,
  wake: 0.6,
} as const;

// Plan.md 12.14 real-time numbers (hero walks 2.0 tiles/s).
export const PREDATOR_NOTICE_RADIUS = 6;
export const PREDATOR_CHASE_SPEED = 2.4;
export const PREDATOR_GIVE_UP_DIST = 10;
export const PREDATOR_GIVE_UP_SECONDS = 15;
export const PREDATOR_FIRE_KEEPOUT = 3; // a lit fire keeps them this far
export const PREDATOR_ATTACK_REACH = 0.85;
// After a mauling or a driven-off hunter, the next hunt waits at
// least this long (old: one hunter, encounters spread by the roll).
export const PREDATOR_COOLDOWN_SECONDS = 90;

export interface PredatorRiskInputs {
  day: number;
  tile: string | null;
  nearFire: boolean;
  sheltered?: boolean;
  hut?: boolean;
  torchLit?: boolean;
  lookout?: boolean;
  rawFood?: boolean;
  dogWith?: boolean;
  company?: number; // living actors within 2 tiles, self included
  weatherPred: number; // wx().pred: fog 1.5, storm 0.5, ...
}

// Encounter chance per old tick here (old predatorRisk). Shelter /
// hut / lookout have no buildings yet (Slice 6) but the shares are
// ported so those systems only have to supply the flags.
export function predatorRiskPerTick(inputs: PredatorRiskInputs): number {
  if (inputs.day < PREDATORS.fromDay || inputs.nearFire) return 0;
  let p = inputs.tile === "F" || inputs.tile === "M" ? PREDATORS.rough : PREDATORS.calm;
  if (inputs.hut) p *= PREDATORS.shelter / 2.5;
  else if (inputs.sheltered) p *= PREDATORS.shelter;
  if (inputs.torchLit) p *= PREDATORS.shelter;
  if (inputs.lookout) p *= 0.5;
  if (inputs.rawFood) p *= PREDATORS.raw;
  if (inputs.dogWith) p *= DOG.pred;
  const company = inputs.company ?? 1;
  if (company > 1) p /= Math.sqrt(company);
  return p * inputs.weatherPred;
}

// Fight/flee odds when it closes in (old boarOdds, neutral traits /
// mood / conditions): spear and bow help the fight, the dog helps
// both, injury hurts both.
export function predatorOdds(opts: {
  fightingLevel?: number;
  sneakingLevel?: number;
  injury?: number;
  spear?: boolean;
  bowWithArrows?: boolean;
  dogWith?: boolean;
}): { fight: number; flee: number } {
  const clamp = (n: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, n));
  const fit = 0.1 * (opts.injury ?? 0);
  return {
    fight: clamp(
      0.25 + 0.06 * (opts.fightingLevel ?? 0) + (opts.dogWith ? 0.05 : 0) +
        (opts.spear ? 0.2 : 0) + (opts.bowWithArrows ? 0.15 : 0) - fit,
      0.05, 0.9,
    ),
    flee: clamp(
      0.45 + 0.04 * (opts.sneakingLevel ?? 0) + (opts.dogWith ? 0.03 : 0) - fit,
      0.1, 0.9,
    ),
  };
}

// ---- The dog (old dog.js) ----
export const DOG = {
  fromDay: 3,
  byDay: 6,
  tameAt: 90,
  leaveAt: 30,
  hp: 10,
  hunt: 0.08,
  retrieve: 0.2,
  wake: 0.15,
  pred: 0.75,
  returnAfterTicks: 72,
} as const;

export const DOG_FOLLOW_SPEED = 2.3; // trots after a walking hero
export const DOG_FOLLOW_DIST = 1.1; // settles this close
export const DOG_WANDER_SPEED = 0.7;

const DOG_NAMES = [
  "Bracken", "Pip", "Sorrel", "Tarn", "Moss", "Juniper",
  "Flint", "Wren", "Alder", "Briar", "Clover", "Rowan",
];

export function dogName(seed: number): string {
  const rng = seeded((Number.isInteger(seed) ? seed : 1) * 104729 + 977);
  return DOG_NAMES[Math.floor(rng() * DOG_NAMES.length) % DOG_NAMES.length] as string;
}

// What a portion does for the dog: belly and trust (old DOG_FOOD,
// preference order is table order).
export const DOG_FOOD: Readonly<Record<string, { gain: number; trust: number }>> = {
  meat: { gain: 55, trust: 34 },
  fish: { gain: 45, trust: 28 },
  crab: { gain: 35, trust: 24 },
  eggs: { gain: 35, trust: 22 },
  cooked: { gain: 55, trust: 32 },
  stew: { gain: 60, trust: 34 },
  soup: { gain: 45, trust: 26 },
  trailmix: { gain: 50, trust: 28 },
  dried: { gain: 50, trust: 28 },
  salted: { gain: 50, trust: 28 },
  jam: { gain: 25, trust: 16 },
  berries: { gain: 20, trust: 14 },
};

export const DOG_FOOD_PREF: readonly string[] = Object.keys(DOG_FOOD);

// Trust from one portion: the first of a day counts most, so taming
// takes days, not a spam of portions (old feedDog).
export function dogTrustGain(item: string, feedsToday: number): number {
  const trust = DOG_FOOD[item]?.trust ?? 0;
  return feedsToday === 0 ? trust : feedsToday === 1 ? Math.ceil(trust / 3) : 5;
}

// Hunger drain per old tick (old dogTick): following costs most,
// sleep least, foul weather and winter nights bite unsheltered.
export function dogHungerPerTick(opts: {
  following: boolean;
  heroAsleep: boolean;
  foulWeather: boolean;
  winterNight: boolean;
  covered: boolean;
}): number {
  let drain = opts.heroAsleep ? 0.4 : opts.following ? 0.8 : 0.55;
  if (opts.foulWeather && !opts.covered) drain += 0.4;
  if (opts.winterNight && !opts.covered) drain += 0.2;
  return drain;
}
