// Needs and health, ported from the old engine (engine/core/needs.js for
// the constants, engine/run/tick.js tickOne for how they are applied,
// engine/character/health.js for weak/vitals, engine/actors/actor.js
// makeActor for the starting values). Rates are per old tick (one game
// hour) and rescale to per-step through rules/time-scale.ts (plan.md 12.2).
//
// Inputs the old tick read from systems that are not ported yet (weather and
// seasons in Slice 3, clothing, mood, conditions, traits) arrive as neutral
// defaults in NeedsInputs; each later slice fills its own fields in. Warmth
// in particular runs on a neutral sky for now: spring daylight, no weather
// chill, no wetness, no clothing, no fire or shelter unless the caller says
// so. The formula itself is the old one, unchanged.

import { perStep, tickOfDayAtStep, ticksToSteps } from "./time-scale.ts";

// Needs run 0 = empty to 100 = full. LOW is the warning threshold.
export const MAX_NEED = 100;
export const HP_MAX = 20;
export const LOW = 20;

// Drain and recovery per old tick. Sleep drains hunger/thirst at half rate
// and restores energy at sleepEnergy times the rest quality; sleepRough is
// the rest quality on bare ground (old clothing.js restQuality). Tuned for
// real time in S3-T6 (plan.md 12.3): the old rates (1.2/1.5/1, sleep 6)
// left keeping alive at ~8% of waking time; see tools/balance-report.md.
export const RATE = { hunger: 1.7, thirst: 2.1, energy: 1.25, sleepEnergy: 4, sleepRough: 0.5 };

// Warmth change per old tick: day/night ambient interpolated by daylight,
// a fire adds heat, a shelter keeps shelterKeeps of the cold out.
export const WARM = { day: 1, night: -3, fire: 4, shelterKeeps: 0.4 };

// HP lost per old tick while the cause lasts.
export const DMG = { thirst: 2, hunger: 1, cold: 2, bleed: 1, sick: 1 };

// Injury and illness severity run 0..MAX_LEVEL; bleeding damage starts at
// injury 2, sickness damage at illness MAX_LEVEL.
export const MAX_LEVEL = 3;

// With no damage cause, +1 HP every REGEN_EVERY old ticks (scaled by heal
// multipliers) when unhurt, well, and hunger/thirst/warmth are at REGEN_AT
// or better. Rescaled, that is a continuous rate (see regenPerStep).
export const REGEN_EVERY = 3;
export const REGEN_AT = 40;

// Exhaustion: at zero energy the actor collapses and sleeps this many old
// ticks where they stand (old advance()).
export const COLLAPSE_TICKS = 6;
export const COLLAPSE_STEPS = ticksToSteps(COLLAPSE_TICKS);
// Woken early (an order, or danger from Slice 3) at zero energy, the actor
// gets this long awake before exhaustion drops them again, so waking is
// never an instant re-collapse loop. New for real time; the old game had
// no orders to give a collapsed castaway mid-sleep.
export const WAKE_GRACE_STEPS = 1200; // 60 real seconds

// Moving drains energy 1.2x; overheating drains thirst 1.25x, energy 1.2x;
// sleeping drains hunger and thirst at half rate (old tickOne).
export const MOVE_ENERGY_MUL = 1.2;
export const HOT_THIRST_MUL = 1.25;
export const HOT_ENERGY_MUL = 1.2;
export const SLEEP_DRAIN_MUL = 0.5;
// A carried torch is a little warmth in the hand (old tickOne).
export const TORCH_WARMTH = 1;

// What drinking restores: the old DRINK constant was 60, retuned in
// S3-T6 (plan.md 12.3). EAT_GAIN is a leftover placeholder; the gain
// comes from the food actually eaten (rules/items.ts).
export const DRINK_GAIN = 28;
export const EAT_GAIN = 40;

export interface NeedsState {
  hunger: number;
  thirst: number;
  warmth: number;
  energy: number;
  hp: number;
  maxHp: number;
}

// Starting values from the old makeActor: needs 80/80/80, energy 90, full HP.
export function startingNeeds(maxHp: number = HP_MAX): NeedsState {
  return { hunger: 80, thirst: 80, warmth: 80, energy: 90, hp: maxHp, maxHp };
}

export type NeedName = "hunger" | "thirst" | "warmth" | "energy";
export const NEED_NAMES: readonly NeedName[] = ["hunger", "thirst", "warmth", "energy"];

// Everything outside the body that bends the rates. All defaults are the
// neutral old-game values, so a bare {} is a healthy castaway with average
// traits, no clothes effect, calm weather and no cover.
export interface NeedsInputs {
  sleeping?: boolean;
  moving?: boolean;
  // Trait/stat multipliers (old character mods): hunger, thirst, tire, cold.
  hungerMul?: number;
  thirstMul?: number;
  tireMul?: number;
  coldMul?: number;
  // Mood drain multiplier while awake, illness drain multiplier.
  drainMul?: number;
  sickMul?: number;
  // Illness rest/tire multipliers and mood rest multiplier.
  restMul?: number;
  illRestMul?: number;
  illTireMul?: number;
  overheating?: boolean;
  // Weather (Slice 3): thirst/rest multipliers and the chill added to ambient.
  weatherThirstMul?: number;
  weatherRestMul?: number;
  chill?: number;
  // Cover: sheltered blunts weather thirst/rest and keeps coverKeeps of the
  // cold out (shelter 0.4, hut and insulation lower; old camp.js coverKeeps).
  sheltered?: boolean;
  coverKeeps?: number;
  // Rest quality while sleeping (old restQuality: rough 0.5 up to hut 1.6).
  restQuality?: number;
  // Daylight 0..1 for the ambient warmth interpolation.
  daylight?: number;
  // Clothing warmth share 0..0.6 kept out of the cold, wet-clothes chill.
  clothingWarm?: number;
  wetChill?: number;
  nearFire?: boolean;
  torchLit?: boolean;
  injury?: number;
  illness?: number;
  // Heal-time multiplier (traits/illness); higher is slower.
  healMul?: number;
}

// Spring daylight, ported from engine/core/clock.js daylight() with the
// spring dusk/dawn ramps. Seasons arrive in Slice 3; until then every day
// is a spring day, which is also how the old game's first month plays.
// tickOfDay is fractional old ticks since dawn (tick 0 is full daylight).
export const SPRING_DUSK: readonly [number, number] = [14, 17];
export const SPRING_DAWN: readonly [number, number] = [21.5, 24];

function ramp(x: number, range: readonly [number, number]): number {
  return Math.min(1, Math.max(0, (x - range[0]) / (range[1] - range[0])));
}

export function daylightAtTick(tickOfDay: number): number {
  const h = ((tickOfDay % 24) + 24) % 24;
  if (h < 12) return ramp(h + 24, SPRING_DAWN);
  if (h < SPRING_DAWN[0]) return 1 - ramp(h, SPRING_DUSK);
  return ramp(h, SPRING_DAWN);
}

export function daylightAtStep(step: number): number {
  return daylightAtTick(tickOfDayAtStep(step));
}

// Per-old-tick deltas for the four needs, exactly as old tickOne computes
// them before clamping. The sim rescales with perStep().
export interface NeedDeltas {
  hunger: number;
  thirst: number;
  warmth: number;
  energy: number;
}

export function needDeltasPerTick(inputs: NeedsInputs): NeedDeltas {
  const sleeping = inputs.sleeping ?? false;
  const sheltered = inputs.sheltered ?? false;
  const hot = inputs.overheating ?? false;
  const weatherThirst = inputs.weatherThirstMul ?? 1;

  const hunger =
    -RATE.hunger * (inputs.hungerMul ?? 1) * (sleeping ? SLEEP_DRAIN_MUL : (inputs.drainMul ?? 1)) * (inputs.sickMul ?? 1);
  const thirst =
    -RATE.thirst *
    (inputs.thirstMul ?? 1) *
    (sleeping ? SLEEP_DRAIN_MUL : (inputs.drainMul ?? 1)) *
    (inputs.sickMul ?? 1) *
    (hot ? HOT_THIRST_MUL : 1) *
    (sheltered ? 1 + (weatherThirst - 1) / 2 : weatherThirst);
  const energy = sleeping
    ? RATE.sleepEnergy *
      (inputs.restQuality ?? RATE.sleepRough) *
      (inputs.restMul ?? 1) *
      (inputs.illRestMul ?? 1) *
      (sheltered ? 1 : (inputs.weatherRestMul ?? 1))
    : -RATE.energy *
      (inputs.tireMul ?? 1) *
      (inputs.illTireMul ?? 1) *
      (inputs.drainMul ?? 1) *
      (inputs.moving ? MOVE_ENERGY_MUL : 1) *
      (hot ? HOT_ENERGY_MUL : 1);

  // Ambient warmth: night-to-day by daylight, plus weather chill. Cover,
  // body and clothing only blunt actual cold; wet clothes pull heat away;
  // a fire (or a torch) adds heat on top.
  let cold = WARM.night + (WARM.day - WARM.night) * (inputs.daylight ?? 1) + (inputs.chill ?? 0);
  if (cold < 0 && sheltered) cold *= inputs.coverKeeps ?? WARM.shelterKeeps;
  if (cold < 0) cold *= (inputs.coldMul ?? 1) * (1 - (inputs.clothingWarm ?? 0));
  cold -= inputs.wetChill ?? 0;
  const warmth = cold + (inputs.nearFire ? WARM.fire : inputs.torchLit ? TORCH_WARMTH : 0);

  return { hunger, thirst, warmth, energy };
}

// HP lost per old tick from empty needs and untreated injury/illness,
// judged on the already-clamped needs (old tickOne).
export function damagePerTick(needs: NeedsState, inputs: NeedsInputs): number {
  return (
    (needs.thirst <= 0 ? DMG.thirst : 0) +
    (needs.hunger <= 0 ? DMG.hunger : 0) +
    (needs.warmth <= 0 ? DMG.cold : 0) +
    ((inputs.injury ?? 0) >= 2 ? DMG.bleed : 0) +
    ((inputs.illness ?? 0) >= MAX_LEVEL ? DMG.sick : 0)
  );
}

// Whether HP regen applies this step, and at what per-step rate. The old
// game grants +1 HP on ticks divisible by round(REGEN_EVERY * healMul) when
// nothing is damaging the actor, they are unhurt and well, and hunger,
// thirst and warmth are all at REGEN_AT or better. Rescaled to real time
// the same average rate runs continuously: 1 HP per REGEN_EVERY old ticks.
export function regenPerStep(needs: NeedsState, inputs: NeedsInputs): number {
  if (damagePerTick(needs, inputs) > 0) return 0;
  if ((inputs.injury ?? 0) !== 0 || (inputs.illness ?? 0) !== 0) return 0;
  if (needs.hunger < REGEN_AT || needs.thirst < REGEN_AT || needs.warmth < REGEN_AT) return 0;
  if (needs.hp >= needs.maxHp) return 0;
  const every = Math.max(1, Math.round(REGEN_EVERY * (inputs.healMul ?? 1)));
  return perStep(1 / every);
}

export function clampNeed(value: number): number {
  return Math.min(MAX_NEED, Math.max(0, value));
}

// How many of energy/hunger/thirst are below LOW (old health.js weak()).
export function weakCount(needs: NeedsState): number {
  return (needs.energy < LOW ? 1 : 0) + (needs.hunger < LOW ? 1 : 0) + (needs.thirst < LOW ? 1 : 0);
}

// The vitals snapshot stamped on events (old health.js vitals()).
export interface Vitals {
  hp: number;
  hunger: number;
  thirst: number;
  warmth: number;
  energy: number;
}

export function vitals(needs: NeedsState): Vitals {
  return {
    hp: needs.hp,
    hunger: needs.hunger,
    thirst: needs.thirst,
    warmth: needs.warmth,
    energy: needs.energy,
  };
}

// Why an actor at zero HP died, in the old tickOne priority order.
export type DeathCause = "thirst" | "cold" | "hunger" | "bleed" | "illness" | "age" | "dark" | "wolf" | "boar" | "unknown";

export function deathCause(needs: NeedsState, inputs: NeedsInputs): DeathCause {
  if (needs.thirst <= 0) return "thirst";
  if (needs.warmth <= 0) return "cold";
  if (needs.hunger <= 0) return "hunger";
  if ((inputs.injury ?? 0) >= 2) return "bleed";
  if ((inputs.illness ?? 0) >= MAX_LEVEL) return "illness";
  return "unknown";
}
