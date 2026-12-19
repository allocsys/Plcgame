// Infection: the voice seeds a thread of itself into someone the host
// is close to (plan.md 8b). Contact builds exposure, a roll decides if
// it takes, the seed incubates, then he is a carrier we can nudge like
// the host. Pure constants and formulas; sim/infection.ts (P7c-2) owns
// the mutation. A leaf module: openness arrives as a number, so this
// file never imports rules/mind.ts (which imports it).
import { clamp } from "./bonds.ts";
import { ticksToSteps } from "./time-scale.ts";

export type InfectionStage = "none" | "seeded" | "carrier";
export const INFECTION_STAGES: readonly InfectionStage[] = ["none", "seeded", "carrier"];

export interface InfectionState {
  stage: InfectionStage;
  sinceStep: number; // step the seed took (seeded) or he matured (carrier); -1 while none
  exposure: number; // 0..EXPOSURE_MAX, contact so far toward the next roll
}

export function startInfection(): InfectionState {
  return { stage: "none", sinceStep: -1, exposure: 0 };
}

export const isInfected = (inf: InfectionState): boolean => inf.stage !== "none";
export const isCarrier = (inf: InfectionState): boolean => inf.stage === "carrier";

// ---- The gate: how many carriers the voice can hold ----
export const CARRIER_MIN_LEVEL = 3;
export const CARRIER_LEVELS_PER_SLOT = 3;

// None before level 3, then one more slot every three levels.
export function carrierCap(level: number): number {
  const lv = Math.floor(level);
  if (!(lv >= CARRIER_MIN_LEVEL)) return 0;
  return 1 + Math.floor((lv - CARRIER_MIN_LEVEL) / CARRIER_LEVELS_PER_SLOT);
}

// Seeded and full carriers both count against the cap.
export const canSeed = (infected: number, level: number, bonus = 0): boolean =>
  infected < carrierCap(level) + (carrierCap(level) > 0 ? Math.max(0, bonus) : 0);

// ---- Contact builds exposure ----
export const EXPOSURE_MAX = 100;
export const EXPOSURE_NEEDED = 12; // exposure that earns a roll
export const CONTACT_BOND_MIN = 20; // a stranger's bond is too thin to carry the thread
export const CONTACT_BASE = 1; // per game hour near the host
export const CONTACT_FOOD = 1; // ... sharing a meal
export const CONTACT_CAMP = 1; // ... sharing the camp
export const CONTACT_SLEEP = 1.5; // ... sleeping nearby
export const CONTACT_RANGE = 6; // tiles: within earshot of the host

export interface Contact {
  bond: number; // 0..100 toward the host
  near: boolean; // within earshot of the host this hour
  sharedFood: boolean;
  sharedCamp: boolean;
  sleepingNear: boolean;
}

// Exposure gained over one game hour. Nothing without presence and a
// bond; closer bonds soak it up faster.
export function contactGain(c: Contact): number {
  if (!c.near || c.bond < CONTACT_BOND_MIN) return 0;
  const parts = CONTACT_BASE + (c.sharedFood ? CONTACT_FOOD : 0) +
    (c.sharedCamp ? CONTACT_CAMP : 0) + (c.sleepingNear ? CONTACT_SLEEP : 0);
  return parts * clamp(c.bond, 0, 100) / 50;
}

export const readyToRoll = (inf: InfectionState): boolean =>
  inf.stage === "none" && inf.exposure >= EXPOSURE_NEEDED;

export function addExposure(inf: InfectionState, amount: number): void {
  if (inf.stage !== "none" || !(amount > 0)) return;
  inf.exposure = clamp(inf.exposure + amount, 0, EXPOSURE_MAX);
}

// ---- The roll ----
export const INFECT_BASE = 0.15;
export const INFECT_OPEN_MULT = 1.5; // openness (-0.25..0.25) counts more than for a nudge
export const INFECT_MOOD_SPAN = 0.25; // a miserable target takes it up to this much easier
export const INFECT_TIRED_SPAN = 0.15; // so does an exhausted one
export const INFECT_LEVEL_STEP = 0.02; // per level above the gate
export const INFECT_MIN = 0.05;
export const INFECT_MAX = 0.85;

// Chance the thread takes. His openness (low will, high intuition and
// intelligence) is passed in; mood and tiredness are 0..100.
export function infectChance(opts: {
  open: number; mood: number; tired: number; level: number;
}): number {
  const mood = clamp(opts.mood, 0, 100);
  const raw = INFECT_BASE + INFECT_OPEN_MULT * opts.open +
    INFECT_MOOD_SPAN * (50 - mood) / 50 +
    INFECT_TIRED_SPAN * clamp(opts.tired, 0, 100) / 100 +
    INFECT_LEVEL_STEP * Math.max(0, Math.floor(opts.level) - CARRIER_MIN_LEVEL);
  return clamp(raw, INFECT_MIN, INFECT_MAX);
}

// A roll that misses spends the exposure; he has to be near us again.
export function missedRoll(inf: InfectionState): void {
  inf.exposure = 0;
}

// ---- Stages ----
export const INCUBATION_HOURS = 4; // game hours from seeded to carrier
export const incubationSteps = (): number => ticksToSteps(INCUBATION_HOURS);

export function seed(inf: InfectionState, step: number): void {
  inf.stage = "seeded";
  inf.sinceStep = step;
  inf.exposure = 0;
}

export const matured = (inf: InfectionState, step: number): boolean =>
  inf.stage === "seeded" && step - inf.sinceStep >= incubationSteps();

export function mature(inf: InfectionState, step: number): void {
  inf.stage = "carrier";
  inf.sinceStep = step;
}

// The thread is gone (purged, forgotten, or the carrier died).
export function clearInfection(inf: InfectionState): void {
  inf.stage = "none";
  inf.sinceStep = -1;
  inf.exposure = 0;
}

// ---- Upkeep: each carrier splits our attention ----
export const UPKEEP_NUDGE_STEP = 0.15; // strain per nudge, per carrier held
export const UPKEEP_XP_STEP = 0.2; // xp slows by this per carrier held

export const nudgeUpkeep = (carriers: number, relief = 1): number =>
  1 + UPKEEP_NUDGE_STEP * relief * Math.max(0, Math.floor(carriers));
export const xpUpkeep = (carriers: number): number =>
  1 / (1 + UPKEEP_XP_STEP * Math.max(0, Math.floor(carriers)));

// ---- Tells: someone may notice ----
export const TELL_SEEDED = 0.03; // per game hour, odd dreams and a slight tell
export const TELL_CARRIER = 0.06;
export const TELL_OUTSIDE_MULT = 2; // a carrier outside the party acts oddly
export const TELL_INTUITION_STEP = 0.02; // per point of observer intuition above 3
export const TELL_MAX = 0.5;
export const TELL_SUSPICION = 2; // the host's suspicion when someone notices a tell

// Chance, per game hour, that an observer notices a carrier's tells.
export function tellChance(stage: InfectionStage, inParty: boolean, observerIntuition: number): number {
  if (stage === "none") return 0;
  const base = stage === "seeded" ? TELL_SEEDED : TELL_CARRIER;
  const keen = Math.max(0, observerIntuition - 3) * TELL_INTUITION_STEP;
  return clamp((base + keen) * (inParty ? 1 : TELL_OUTSIDE_MULT), 0, TELL_MAX);
}

// ---- Carrier as a lifeboat (plan.md 8a) ----
// Leaping into a carrier needs no roll and no Adrift window; the shock
// of the old host's death is this share of the usual one.
export const CARRIER_SHOCK_MULT = 0.5;

// ---- Save backfill ----
export function cleanInfection(value: unknown): InfectionState {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return startInfection();
  const raw = value as Record<string, unknown>;
  const stage = INFECTION_STAGES.find((s) => s === raw.stage) ?? "none";
  const exposure = typeof raw.exposure === "number" && Number.isFinite(raw.exposure)
    ? clamp(raw.exposure, 0, EXPOSURE_MAX) : 0;
  if (stage === "none") return { stage, sinceStep: -1, exposure };
  const since = typeof raw.sinceStep === "number" && Number.isFinite(raw.sinceStep) ? raw.sinceStep : -1;
  return {
    stage,
    sinceStep: since >= 0 ? Math.floor(since) : 0,
    exposure: 0, // a carrier or seed needs no further exposure
  };
}
