// The Purger (plan.md 8c, P7g-2). A companion with a keen eye and a
// suspicious or stubborn nature sees the carriers' tells and becomes a
// hunter. His heat rises with the tells he sees; he tests carriers
// (a ritual, a fast, prayers at the lookout), a failed test marks one,
// he warns the host, and at full heat the marked carrier is purged: the
// thread is torn out and the voice loses a little xp. The player's four
// answers: soften him (convert), scare him (silence him for a day),
// make him forget, or infect him (hard). A leaf: numbers and pure
// formulas only, no RNG; sim/purger.ts mutates. It imports nothing but
// bonds and time-scale, so rules/parasite.ts can hold its state.
import { clamp } from "./bonds.ts";
import { STEPS_PER_DAY, ticksToSteps } from "./time-scale.ts";

// ---- Who becomes a hunter ----
export const ZEAL_MIN = 0.4; // below this nobody takes it upon himself
export const ZEAL_INTUITION_STEP = 0.25; // per point of intuition above 3
export const ZEAL_WARY = 0.3;
export const ZEAL_STUBBORN = 0.15;
export const ZEAL_FAIR = 0.1;
export const ZEAL_RECKLESS = -0.1;
export const SPAWN_BASE = 0.1; // per game hour, per unit of zeal and of tells seen
export const SPAWN_MAX = 0.4;
export const TELL_SEEDED_WEIGHT = 0.5; // a seed shows less than a full carrier
export const REST_DAYS = 2; // after a hunter ends, nobody rises for this long
export const restSteps = (): number => REST_DAYS * STEPS_PER_DAY;

const num = (value: unknown, fallback: number): number =>
  typeof value === "number" && Number.isFinite(value) ? value : fallback;

// How driven a person is to root the voice out: sharp eyes plus a
// distrustful, set-in-his-ways nature.
export function zeal(intuition: number, traits: readonly string[]): number {
  const raw = ZEAL_INTUITION_STEP * (num(intuition, 3) - 3) +
    (traits.includes("wary") ? ZEAL_WARY : 0) +
    (traits.includes("stubborn") ? ZEAL_STUBBORN : 0) +
    (traits.includes("fairMinded") ? ZEAL_FAIR : 0) +
    (traits.includes("reckless") ? ZEAL_RECKLESS : 0);
  return clamp(raw, 0, 1);
}

export const eligible = (z: number): boolean => z >= ZEAL_MIN;

// Chance per game hour that a candidate takes it up. `seen` is the
// weight of tells on show (a carrier counts 1, a seed counts a half).
export const spawnChance = (z: number, seen: number): number =>
  clamp(SPAWN_BASE * num(z, 0) * num(seen, 0), 0, SPAWN_MAX);

// ---- Heat: how close he is to acting ----
export const HEAT_MAX = 100;
export const HEAT_STEP = 1.5; // per game hour, per unit of tells seen
export const HEAT_FADE = 2; // per game hour when there is nothing to see
export const WATCH_HEAT = 15; // the player notices he is watching
export const TEST_HEAT = 30; // he starts testing carriers
export const EXPOSE_HEAT = 55; // a marked carrier is reported to the host
export const PURGE_HEAT = 90; // a marked carrier is purged
export const AFTER_PURGE_HEAT = 30; // he stays keen with others left

export const heatGain = (seen: number, z: number): number =>
  HEAT_STEP * Math.max(0, num(seen, 0)) * (1 + clamp(num(z, 0), 0, 1));

// ---- Tests ----
export const TEST_GAP_HOURS = 6;
export const testGapSteps = (): number => ticksToSteps(TEST_GAP_HOURS);
export const TEST_FAIL_HEAT = 20; // a failed test sharpens his eye
export const TEST_PASS_HEAT = 12; // a passed one eases him
export const TEST_KINDS = ["a ritual", "a fast", "prayers at the lookout"] as const;

// Chance the carrier fails the test: a full carrier gives himself away
// more than a seed; a strong will helps, a keen hunter hurts.
export function testFail(carrier: boolean, will: number, hunterIntuition: number): number {
  const base = carrier ? 0.5 : 0.25;
  return clamp(base - 0.08 * (num(will, 3) - 3) + 0.06 * (num(hunterIntuition, 3) - 3), 0.1, 0.9);
}

// ---- Exposure and purge ----
export const EXPOSE_SUSPICION = 12; // the host's, when he is told
export const PURGE_SUSPICION = 10; // ... and when a man is dragged through it
export const PURGE_XP_SHARE = 0.1; // of the voice's xp, never a level
export const PURGE_MOOD = 15; // the purged man's mood falls
export const PURGE_BOND = 10; // and his bond to the host

// ---- The four answers ----
export const SOFTEN_FOCUS = 15;
export const SCARE_FOCUS = 10;
export const FORGET_FOCUS = 25;
export const INFECT_FOCUS = 30;
export const SOFTEN_FAIL_HEAT = 10;
export const SOFTEN_FAIL_SUSPICION = 5;
export const SCARE_EASE_HEAT = 15; // a scared man hunts a little less
export const SCARE_FAIL_HEAT = 8;
export const SCARE_FAIL_SUSPICION = 8;
export const SCARE_GRIEVANCE = 8; // he remembers who frightened him
export const SCARE_BOND = 8;
export const SCARE_MOOD = 6;
export const FORGET_FAIL_HEAT = 15;
export const FORGET_FAIL_SUSPICION = 8;
export const FORGET_CORRUPTION = 5; // meddling with a mind leaves taint
export const INFECT_FAIL_HEAT = 25;
export const INFECT_FAIL_SUSPICION = 10;
export const INFECT_RESIST = 0.5; // a hunter takes the thread half as readily
export const SOFTEN_BOND = 5;
export const CALM_MAX = 12; // men who will never hunt again

export const PURGER_ACTIONS = ["soften", "scare", "forget", "infect", "reassure", "cloud"] as const;
export type PurgerAction = (typeof PURGER_ACTIONS)[number];
export const isPurgerAction = (value: unknown): value is PurgerAction =>
  typeof value === "string" && (PURGER_ACTIONS as readonly string[]).includes(value);

// Soften him: bond with the host helps, zeal and a short voice hurt.
export const softenChance = (level: number, bond: number, z: number): number =>
  clamp(0.6 + num(bond, 0) / 250 + 0.02 * (num(level, 1) - 1) - 0.5 * num(z, 0), 0.1, 0.9);

// Scare him: a strong will and a zealot's nerve resist.
export const scareChance = (will: number, z: number): number =>
  clamp(0.8 - 0.12 * (num(will, 3) - 3) - 0.2 * num(z, 0), 0.15, 0.9);

// Make him forget: a sharp mind holds on.
export const forgetChance = (level: number, hunterInt: number): number =>
  clamp(0.45 + 0.05 * (num(level, 1) - 1) - 0.1 * (num(hunterInt, 3) - 3), 0.1, 0.85);

// Infecting a hunter is the usual roll at a fraction.
export const hunterInfectChance = (base: number): number =>
  clamp(num(base, 0) * INFECT_RESIST, 0.05, 0.6);

// ---- State ----
export interface PurgerState {
  hunter: number | null; // actor id, null when nobody hunts
  heat: number; // 0..HEAT_MAX
  known: boolean; // the player has seen him watching
  lastTest: number | null; // step of his last test
  marked: number | null; // a carrier that failed a test
  told: boolean; // the host has been warned about the marked one
  silencedUntil: number | null; // scared quiet until this step
  restUntil: number; // nobody rises before this step
  purged: number; // carriers torn out so far
  calm: number[]; // men softened or infected; they never hunt
  // New play (sim/hunter.ts).
  hostNo?: number;
  huntDay?: number;
  restDay?: number;
}

export function startPurger(): PurgerState {
  return { hunter: null, heat: 0, known: false, lastTest: null, marked: null, told: false, silencedUntil: null, restUntil: 0, purged: 0, calm: [] };
}

const id = (value: unknown): number | null => {
  const n = num(value, -1);
  return n >= 0 ? Math.floor(n) : null;
};

// Save backfill: old saves have no hunter. Junk drops, and the fields
// of a hunt that is not running are wiped.
export function cleanPurger(value: unknown): PurgerState {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return startPurger();
  const raw = value as Record<string, unknown>;
  const hunter = id(raw.hunter);
  const calm = Array.isArray(raw.calm)
    ? [...new Set(raw.calm.filter((n): n is number => typeof n === "number" && Number.isInteger(n) && n >= 0))].slice(-CALM_MAX)
    : [];
  const base = { ...startPurger(), restUntil: Math.max(0, num(raw.restUntil, 0)),
    ...(typeof raw.hostNo === "number" ? { hostNo: raw.hostNo } : {}),
    ...(typeof raw.huntDay === "number" ? { huntDay: raw.huntDay } : {}),
    ...(typeof raw.restDay === "number" ? { restDay: raw.restDay } : {}), purged: Math.max(0, Math.min(999, Math.floor(num(raw.purged, 0)))), calm };
  if (hunter === null) return base;
  const marked = id(raw.marked);
  return {
    ...base,
    hunter,
    heat: clamp(num(raw.heat, 0), 0, HEAT_MAX),
    known: raw.known === true,
    lastTest: typeof raw.lastTest === "number" && Number.isFinite(raw.lastTest) ? raw.lastTest : null,
    marked,
    told: marked !== null && raw.told === true,
    silencedUntil: typeof raw.silencedUntil === "number" && Number.isFinite(raw.silencedUntil) ? raw.silencedUntil : null,
  };
}
