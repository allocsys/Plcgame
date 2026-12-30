// The mind of a host (plan.md sections 3-6): strain (the toll the
// voice takes on him) and suspicion (his growing sense of it). Pure
// constants and pure formulas; the sim owns mutation. P1 only adds
// the state and the maths. Nothing reads them in play yet.
import type { CharStats } from "./bonds.ts";
import { clamp } from "./bonds.ts";
import type { DiscoveryState, MindPath } from "./discovery.ts";
import { MIND_PATHS, PATH_ACCEPT, cleanDiscovery, knowsVoice, startDiscovery } from "./discovery.ts";
import { cleanKnown } from "./hunch.ts";
import type { InfectionState } from "./infection.ts";
import { cleanInfection, startInfection } from "./infection.ts";
import { perStep, ticksToSteps } from "./time-scale.ts";
import type { Want } from "./wants.ts";
import { cleanWants } from "./wants.ts";
import type { WantLife } from "./want-life.ts";
import { cleanForageMind, startForageMind } from "./forage-mind.ts";
import type { ForageMind } from "./forage-mind.ts";
import { cleanWantLife, startWantLife } from "./want-life.ts";

export type NudgeKind =
  "go" | "do" | "make" | "use" | "sleep" | "suggest" | "invite" | "hush" | "hunch" | "insight" | "gift";
export const NUDGE_KINDS: readonly NudgeKind[] =
  ["go", "do", "make", "use", "sleep", "suggest", "invite", "hush", "hunch", "insight", "gift"];

// Base strain per nudge kind (plan.md section 3), all tunable.
export const BASE_STRAIN: Readonly<Record<NudgeKind, number>> = {
  go: 3, do: 6, make: 5, use: 5, sleep: 1, suggest: 4, invite: 4, hush: 0, hunch: 12, insight: 25, gift: 45,
};

// Charisma recruiting (plan.md 8b): a thought that he should hear out a
// castaway who waits at camp. When he takes it up, his own pitch lands
// a little better. The roll itself stays his (rules/persuasion.ts).
export const INVITE_NUDGE_BONUS = 0.1;

// How he stands toward the voice once he knows (plan.md section 8).
export type { MindPath };
export { MIND_PATHS };

export const MIND_MAX = 100;
export const RECENT_MAX = 8;

// Awareness stages from suspicion (plan.md section 6): unaware
// under 25, uneasy 25-50, suspicious 50-80, aware 80 and over.
export type MindStage = 1 | 2 | 3 | 4;
export const STAGE_AT: readonly [number, number, number] = [25, 50, 80];

// Strain bands (plan.md section 5).
export type StrainBand = "clear" | "headache" | "pounding" | "refusing";
export const STRAIN_HEADACHE = 30;
export const STRAIN_POUNDING = 60;
export const STRAIN_REFUSE = 85;
// At full strain he collapses and sleeps where he stands (plan.md 5),
// and whoever sees it wonders: the same spike as an overshadow.
export const STRAIN_COLLAPSE = MIND_MAX;
export const COLLAPSE_SUSPICION = 15;

// Per game hour: strain heals while he is left alone, faster asleep,
// and half as fast within an hour of any nudge. Suspicion fades slowly.
export const STRAIN_RECOVER_AWAKE = 3;
export const STRAIN_RECOVER_ASLEEP = 12;
export const RECENT_NUDGE_HOURS = 1;
export const SUSPICION_DECAY_HOUR = 0.5;

// How far a nudge sits from his own idea changes its price.
export const COST_MIN_MULT = 0.5;
export const COST_MAX_MULT = 2;

export interface NudgeRecord {
  kind: NudgeKind;
  target: number | null; // entity or actor id, null for the ground
  step: number;
}

// What an accepted nudge will do once the lag has passed. Plain
// data on the host's mind; it is not saved (cleanMind drops it).
export type NudgeAct =
  | { t: "go"; x: number; y: number }
  | { t: "do"; target: number; action: string | null }
  | { t: "make"; recipe: string }
  | { t: "use"; item: string }
  | { t: "sleep" }
  // He tells a companion (who) or the whole party (who null) to do it.
  | { t: "suggest"; who: number | null; action: string; target: number | null; queue: boolean }
  // He hears out the castaway waiting at camp and asks him to join.
  | { t: "invite" };

export interface PendingNudge {
  kind: NudgeKind;
  act: NudgeAct;
  due: number; // step it takes effect
  waitIdle: boolean; // deferred: only when he has nothing on
  until: number; // a deferred thought fades after this step
  follow?: number; // deferred: the chance he still does it once free (plan.md 2: "maybe")
  dream?: boolean; // given in his sleep: waits for him to wake (P7e-1)
}

// Strain break / harmonise watch (rules/strain-break.ts): how long
// he has sat at refusing strain, how long he has been calm, when
// he last broke, and whether head and voice are in step.
export interface StrainWatch {
  highSteps: number; // awake steps at refusing strain, in a row
  calmSteps: number; // steps under a headache, in a row
  lastBreakStep: number | null; // step of the last break (cooldown)
  harmonised: boolean; // calm long enough: faster recovery
  breaks: number; // lifetime breaks, for the journal/UI
}

export function startStrainWatch(): StrainWatch {
  return { highSteps: 0, calmSteps: 0, lastBreakStep: null, harmonised: false, breaks: 0 };
}

export interface MindState {
  strain: number; // 0..100, paid by him
  strainWatch: StrainWatch; // break/harmonise counters
  suspicion: number; // 0..100, how near he is to noticing us
  residue: number; // floor suspicion never decays below
  path: MindPath;
  recent: NudgeRecord[]; // newest last, at most RECENT_MAX
  pending: PendingNudge | null; // accepted or deferred, not yet acted on
  lastGift: number | null; // step the last Gift landed, null if never (hard cooldown)
  known: string[]; // gated recipes he has thought of (hunch or unaided)
  discovery: DiscoveryState; // the Discovery branch (plan.md section 8)
  infection: InfectionState; // seeded or carrier of the voice (plan.md 8b)
  wants: Want[]; // a dream and a fear, drawn on the first nudge (plan.md 14.6)
  wantLife: WantLife; // fed, renewal (FLOW-6b)
  forage: ForageMind; // what he has thought about the food around camp (FORAGE-AI)
}

export function startMind(): MindState {
  return { strain: 0, strainWatch: startStrainWatch(), suspicion: 0, residue: 0, path: "none", recent: [], pending: null, lastGift: null, known: [], discovery: startDiscovery(), infection: startInfection(), wants: [], wantLife: startWantLife(), forage: startForageMind() };
}

export function stageOf(suspicion: number): MindStage {
  if (suspicion >= STAGE_AT[2]) return 4;
  if (suspicion >= STAGE_AT[1]) return 3;
  if (suspicion >= STAGE_AT[0]) return 2;
  return 1;
}

// The stage that shapes how he treats a thought. Once he knows about
// the voice (Partner, Cowed, Ally) he no longer tests it.
export function effStage(mind: MindState): MindStage {
  return knowsVoice(mind.path) ? 1 : stageOf(mind.suspicion);
}

export function strainBand(strain: number): StrainBand {
  if (strain >= STRAIN_REFUSE) return "refusing";
  if (strain >= STRAIN_POUNDING) return "pounding";
  if (strain >= STRAIN_HEADACHE) return "headache";
  return "clear";
}

// What a nudge costs him: base x (2 - fit), clamped, then raised
// while he is already strained. Fit is 0..1.
export function nudgeCost(kind: NudgeKind, fit: number, strain: number): number {
  const mult = clamp(2 - clamp(fit, 0, 1), COST_MIN_MULT, COST_MAX_MULT);
  return BASE_STRAIN[kind] * mult * (1 + clamp(strain, 0, MIND_MAX) / MIND_MAX);
}

// Strain removed in one step. Within an hour of a nudge recovery halves.
export function strainRecoverPerStep(asleep: boolean, nudgedRecently: boolean): number {
  const rate = perStep(asleep ? STRAIN_RECOVER_ASLEEP : STRAIN_RECOVER_AWAKE);
  return nudgedRecently ? rate / 2 : rate;
}

export function suspicionDecayPerStep(): number {
  return perStep(SUSPICION_DECAY_HOUR);
}

// Whether the last nudge is recent enough to slow recovery.
export function nudgedRecently(mind: MindState, step: number): boolean {
  const last = mind.recent[mind.recent.length - 1];
  return !!last && step - last.step < ticksToSteps(RECENT_NUDGE_HOURS);
}

// Work speed while strained (plan.md section 5): clear 1,
// headache -10%, pounding and worse -20%.
export function strainWorkFactor(strain: number): number {
  const band = strainBand(strain);
  return band === "clear" ? 1 : band === "headache" ? 0.9 : 0.8;
}

// Trait nudges to how open he is, on top of his stats.
const TRAIT_OPEN: Readonly<Record<string, number>> = {
  stubborn: -0.08, proud: -0.04, wary: -0.05, cautious: -0.02,
  reckless: 0.03, pragmatic: 0.03, fairMinded: 0.02, loyal: 0,
};

// Openness to a thought that feels like his own: low will, high
// intuition and intelligence help. Stats centre on 3 (defaultStats).
export function openness(stats: CharStats, traits: readonly string[]): number {
  let value = (3 - stats.will) * 0.05 + (stats.intuition - 3) * 0.04 + (stats.int - 3) * 0.03;
  for (const trait of traits) value += TRAIT_OPEN[trait] ?? 0;
  return clamp(value, -0.25, 0.25);
}

// Penalty from the stage he has reached (plan.md section 6).
export const STAGE_PENALTY: Readonly<Record<MindStage, number>> = { 1: 0, 2: 0.05, 3: 0.15, 4: 0.3 };

// Chance he takes the thought as his own:
// clamp(0.10 + 0.55*fit + openness - strainPenalty - stagePenalty, 0.05, 0.95).
// Past the refuse band the answer is 0: he will not listen at all.
// How he stands toward the voice (path) shifts it as well.
export function acceptChance(
  fit: number, open: number, strain: number, stage: MindStage, path: MindPath = "none",
): number {
  if (strain >= STRAIN_REFUSE) return 0;
  const over = clamp((strain - STRAIN_HEADACHE) / (STRAIN_REFUSE - STRAIN_HEADACHE), 0, 1);
  const raw = 0.10 + 0.55 * clamp(fit, 0, 1) + open - over * 0.35 - STAGE_PENALTY[stage] + PATH_ACCEPT[path];
  return clamp(raw, 0.05, 0.95);
}

// Steps between the thought and the act: 1-3 seconds, longer when
// strained, and 20 steps more once he is uneasy or worse.
export function nudgeLagSteps(strain: number, stage: MindStage): number {
  return 20 + Math.round(clamp(strain, 0, MIND_MAX) * 0.4) + (stage >= 2 ? 20 : 0);
}

// A thought he likes but cannot do now is put off: below this fit
// he shrugs it off instead. A put-off thought fades after the window.
export const DEFER_FIT = 0.45;
export const DEFER_LAG_MULT = 3;
export const DEFER_WINDOW_STEPS = 600;

// Suspicion (plan.md section 6): a refused thought +2, repeating the
// same nudge inside the recent window +1, and a thought that clashes
// with his nature (fit under CLASH_FIT) +2 to +6, x1.5 once pounding.
export const RESIST_SUSPICION = 2;
export const REPEAT_SUSPICION = 1;
// Pushing on after his head says no (strain at the refusal line): each
// refused thought still stirs him (plan.md 6, "insisting after a refusal").
export const WALL_SUSPICION = 0.5;
export const CLASH_FIT = 0.3;
export const CLASH_MIN = 2;
export const CLASH_MAX = 6;

export function clashSuspicion(fit: number, strain: number): number {
  const f = clamp(fit, 0, 1);
  if (f >= CLASH_FIT) return 0;
  const base = CLASH_MIN + (CLASH_MAX - CLASH_MIN) * (1 - f / CLASH_FIT);
  return strain >= STRAIN_POUNDING ? base * 1.5 : base;
}

export function addStrain(mind: MindState, amount: number): void {
  mind.strain = clamp(mind.strain + amount, 0, MIND_MAX);
}

// Suspicion never drops below the residue floor.
export function addSuspicion(mind: MindState, amount: number): void {
  mind.suspicion = clamp(mind.suspicion + amount, mind.residue, MIND_MAX);
}

export function raiseResidue(mind: MindState, amount: number): void {
  mind.residue = clamp(mind.residue + amount, 0, MIND_MAX);
  mind.suspicion = Math.max(mind.suspicion, mind.residue);
}

export function recordNudge(mind: MindState, record: NudgeRecord): void {
  mind.recent.push(record);
  if (mind.recent.length > RECENT_MAX) mind.recent.splice(0, mind.recent.length - RECENT_MAX);
}

function num(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

// Save backfill for the break/harmonise watch: older saves start
// unbroken and unharmonised; junk counters drop to zero.
export function cleanStrainWatch(value: unknown): StrainWatch {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return startStrainWatch();
  const raw = value as Record<string, unknown>;
  const count = (v: unknown): number =>
    typeof v === "number" && Number.isFinite(v) ? Math.max(0, Math.floor(v)) : 0;
  return {
    highSteps: count(raw.highSteps),
    calmSteps: count(raw.calmSteps),
    lastBreakStep:
      typeof raw.lastBreakStep === "number" && Number.isFinite(raw.lastBreakStep)
        ? raw.lastBreakStep : null,
    harmonised: raw.harmonised === true,
    breaks: count(raw.breaks),
  };
}

// Save backfill: older saves load Unaware, zero strain; junk drops.
export function cleanMind(value: unknown): MindState {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return startMind();
  const raw = value as Record<string, unknown>;
  const residue = clamp(num(raw.residue, 0), 0, MIND_MAX);
  const path = MIND_PATHS.find((p) => p === raw.path) ?? "none";
  const recent: NudgeRecord[] = [];
  if (Array.isArray(raw.recent)) {
    for (const entry of raw.recent) {
      if (typeof entry !== "object" || entry === null) continue;
      const rec = entry as Record<string, unknown>;
      const kind = NUDGE_KINDS.find((k) => k === rec.kind);
      if (!kind || !Number.isFinite(rec.step)) continue;
      recent.push({
        kind, step: rec.step as number,
        target: typeof rec.target === "number" && Number.isFinite(rec.target) ? rec.target : null,
      });
    }
  }
  return {
    strain: clamp(num(raw.strain, 0), 0, MIND_MAX),
    strainWatch: cleanStrainWatch(raw.strainWatch),
    suspicion: clamp(num(raw.suspicion, residue), residue, MIND_MAX),
    residue,
    path,
    recent: recent.slice(-RECENT_MAX),
    pending: null, // transient: a saved thought is forgotten
    lastGift: typeof raw.lastGift === "number" && Number.isFinite(raw.lastGift) ? raw.lastGift : null,
    known: cleanKnown(raw.known),
    discovery: cleanDiscovery(raw.discovery),
    infection: cleanInfection(raw.infection),
    wants: cleanWants(raw.wants),
    wantLife: cleanWantLife(raw.wantLife),
    forage: cleanForageMind(raw.forage),
  };
}
