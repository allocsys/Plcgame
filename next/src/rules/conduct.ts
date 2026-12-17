// Leadership conduct and rationing (plan.md Slice 4, S4-T3):
// one party conduct score the hero's acts move, judged per
// companion through grievance, masked for a while by charisma,
// plus the sharing policies and the crisis thresholds. Ported
// from engine/actors/conduct.js and the risk half of
// extremes.js. Pure: the sim applies these to state.

import { ticksToSteps } from "./time-scale.ts";
import type { PersonLike, RelState } from "./bonds.ts";
import { clamp, hasTrait } from "./bonds.ts";

export const CONDUCT_START = 50;
export type RationPolicy = "equal" | "need" | "heroFirst";
export const RATIONS: readonly RationPolicy[] = ["equal", "need", "heroFirst"];
export const RATION_LABELS: Readonly<Record<RationPolicy, string>> = {
  equal: "Equal shares", need: "By need", heroFirst: "Hero first",
};

// Conduct state: score is the truth (0 selfish .. 100 selfless);
// masked is how much charisma hides; pending is a policy changed
// but not yet judged at a shared meal; policyDay/owed are the
// anti-farming guards (old #176/#194).
export interface ConductState {
  score: number;
  masked: number;
  exposures: number;
  pending: RationPolicy | null;
  pendingFrom: RationPolicy | null;
  policyDay: number;
  owed: boolean;
}
export const startConduct = (): ConductState => ({
  score: CONDUCT_START, masked: 0, exposures: 0,
  pending: null, pendingFrom: null, policyDay: -1, owed: false,
});

export function cleanConduct(value: unknown): ConductState {
  const o = (value && typeof value === "object" ? value : {}) as Record<string, unknown>;
  const num = (x: unknown, d: number, hi = 100): number =>
    typeof x === "number" && Number.isFinite(x) ? clamp(Math.round(x * 10) / 10, 0, hi) : d;
  const ration = (x: unknown): RationPolicy | null =>
    RATIONS.includes(x as RationPolicy) ? (x as RationPolicy) : null;
  return {
    score: num(o.score, CONDUCT_START),
    masked: num(o.masked, 0, 40),
    exposures: Number.isInteger(o.exposures) && (o.exposures as number) > 0
      ? Math.min(o.exposures as number, 999) : 0,
    pending: ration(o.pending),
    pendingFrom: ration(o.pendingFrom),
    policyDay: Number.isInteger(o.policyDay) && (o.policyDay as number) >= 0
      ? (o.policyDay as number) : -1,
    owed: o.owed === true,
  };
}
export const cleanRation = (value: unknown): RationPolicy =>
  RATIONS.includes(value as RationPolicy) ? (value as RationPolicy) : "equal";

// Conduct events: score delta, and whether companions read it as
// favoritism (fair-minded judges hardest) or as an order (proud
// judges hardest). Old CONDUCT_EVENTS, unchanged.
export interface ConductEventDef { d: number; favoritism?: boolean; order?: boolean }
export const CONDUCT_EVENTS: Readonly<Record<string, ConductEventDef>> = {
  rationHeroFirst: { d: -3, favoritism: true }, rationEqual: { d: 1 }, rationNeed: { d: 2 },
  riskyJobSelf: { d: 3 }, riskyJobCompanion: { d: -3, order: true },
  restSelfFirst: { d: -2, favoritism: true }, restCompanionFirst: { d: 2 },
  healSelfFirst: { d: -2, favoritism: true }, healCompanionFirst: { d: 3 },
  feedSelfFirst: { d: -2, favoritism: true }, feedCompanionFirst: { d: 3 },
  promiseKept: { d: 3 }, promiseBroken: { d: -5 }, leftBehind: { d: -12 },
  shareLoot: { d: 3 }, hoardLoot: { d: -4, favoritism: true }, rescueCompanion: { d: 6 },
};
export type ConductEventKind = keyof typeof CONDUCT_EVENTS;

// What companions currently believe: the mask sits on the truth.
export const perceivedConduct = (conduct: ConductState): number =>
  clamp(conduct.score + conduct.masked, 0, 100);
export const conductLabel = (conduct: ConductState): string => {
  const p = perceivedConduct(conduct);
  return p >= 70 ? "selfless" : p >= 55 ? "fair" : p >= 40 ? "rough"
    : p >= 25 ? "selfish" : "tyrannical";
};
// The HUD read, refined past the bare label (old react.js).
export const conductLine = (conduct: ConductState): string => ({
  selfless: "They read you as selfless — the party would follow you into the surf.",
  fair: "They read you as fair — shares and orders are trusted.",
  rough: "They read you as rough — orders land, but they are watched.",
  selfish: "They read you as selfish — every share is counted twice.",
  tyrannical: "They read you as tyrannical — obedience is fear, not trust.",
}[conductLabel(conduct)] ?? conductLabel(conduct));

// Crisis thresholds (old conductRisk; mutiny is not ported this
// slice, theft/desertion are -- see sim/crisis.ts).
export const conductRisk = (conduct: ConductState): {
  theft: boolean; desertion: boolean; crisisLoyalty: boolean;
} => ({
  theft: conduct.score < 30,
  desertion: conduct.score < 20,
  crisisLoyalty: conduct.score >= 70,
});

// The other extreme: a selfless hero is backed in a crisis. The
// bonus (persuasion pull points) needs the conduct and this
// companion's bond; loyal adds a little more.
export function crisisLoyalty(
  conduct: ConductState, rel: RelState, traits: readonly string[],
): number {
  if (conduct.score < 70 || rel.bond < 55) return 0;
  return clamp(
    (conduct.score - 70) * 0.35 + (rel.bond - 55) * 0.12 +
      (traits.includes("loyal") ? 4 : 0),
    0, 14,
  );
}

export interface ConductContext {
  heroNeed?: number;
  compNeed?: number;
  heroWorst?: boolean;
  heroOnly?: boolean;
  emergency?: boolean;
  worked?: boolean;
}

// Necessity is not selfishness: a justified choice costs nothing.
export function justified(kind: string, ctx: ConductContext = {}): boolean {
  if (ctx.emergency || ctx.heroOnly) return true;
  if (["healSelfFirst", "feedSelfFirst", "restSelfFirst", "rationHeroFirst"].includes(kind)) {
    if (ctx.heroWorst) return true;
    if (ctx.heroNeed !== undefined && ctx.compNeed !== undefined &&
        ctx.heroNeed <= ctx.compNeed) return true;
  }
  return false;
}

// How hard one companion judges an event, by traits.
export function grievanceFactor(
  companion: PersonLike, kind: string, ctx: ConductContext = {},
): number {
  const def = CONDUCT_EVENTS[kind];
  if (!def) return 0;
  let f = 1;
  if (def.favoritism && hasTrait(companion, "fairMinded")) f *= 1.6;
  if (def.order && hasTrait(companion, "proud")) f *= 1.5;
  if (hasTrait(companion, "pragmatic")) f *= ctx.worked ? 0.4 : 0.7;
  if (hasTrait(companion, "loyal")) f *= 0.5;
  if (hasTrait(companion, "wary")) f *= 1.2;
  return f;
}

// How much of a selfish act charisma hides right now, 0..0.6.
// Once exposed it never shields again (old #178).
export const maskShare = (conduct: ConductState, heroCharisma: number): number =>
  conduct.exposures > 0 ? 0 : clamp((heroCharisma - 3) * 0.3, 0, 0.6);

// Share `total` units out under the policy. needs[i] is the need
// being served (lower = worse off); index 0 is the hero.
// Integer shares sum to total, largest remainder first, ties in
// fixed actor order. heroFirst: the hero takes double weight.
export function shareOutShares(
  policy: RationPolicy, total: number, needs: readonly number[],
): number[] {
  const n = Math.max(0, Math.floor(total) || 0);
  if (!needs.length) return [];
  const weights = needs.map((need, i) => {
    if (policy === "need") return Math.max(5, 105 - (Number.isFinite(need) ? need : 80));
    if (policy === "heroFirst") return i === 0 ? 2 : 1;
    return 1;
  });
  const wsum = weights.reduce((a, b) => a + b, 0);
  const raw = weights.map((w) => (n * w) / wsum);
  const shares = raw.map(Math.floor);
  let left = n - shares.reduce((a, b) => a + b, 0);
  const order = raw.map((r, i) => [r - (shares[i] as number), i] as [number, number])
    .sort((a, b) => b[0] - a[0] || a[1] - b[1]);
  for (const [, i] of order) {
    if (!left) break;
    shares[i] = (shares[i] as number) + 1;
    left -= 1;
  }
  return shares;
}

// ---- Crisis extremes (old extremes.js risk half) ----
export const EXTREMES = {
  warnSteps: ticksToSteps(48), // two days of warning
  theftChoiceSteps: ticksToSteps(24),
  cooldownSteps: ticksToSteps(120),
  returnAfterSteps: ticksToSteps(72),
  returnChance: 0.1,
};
export type CrisisKind = "theft" | "desertion" | "mutiny";
export interface CrisisState {
  kind: CrisisKind | "cooldown";
  stage: "warning" | "done" | "cooldown";
  actorId: number | null;
  sinceStep: number;
  untilStep: number;
  stolen: Record<string, number>;
  triedStep: number;
}

export interface ExtremeInputs {
  rel: RelState;
  mood: number;
  traits: readonly string[];
  worstNeed: number;
  hunger: number;
  thirst: number;
  heroSuppliesMore: boolean;
}

// How close one companion is to breaking, 0..120ish.
export function extremeRisk(conduct: ConductState, input: ExtremeInputs): number {
  const { rel } = input;
  let risk = (35 - conduct.score) * 1.2 + rel.grievance * 0.55 +
    (45 - rel.bond) * 0.45 + (45 - input.mood) * 0.25 + (40 - rel.respect) * 0.2;
  const has = (t: string): boolean => input.traits.includes(t);
  if (has("proud")) risk += 8;
  if (has("stubborn")) risk += 6;
  if (has("wary")) risk += 6;
  if (has("fairMinded")) risk += 5;
  if (has("reckless")) risk += 5;
  if (has("pragmatic")) risk += Math.min(input.hunger, input.thirst) < 40 ? 5 : -4;
  if (has("cautious")) risk -= 4;
  if (has("loyal")) risk -= 18;
  if (input.worstNeed < 30) risk += 6;
  return clamp(risk, 0, 120);
}

// Which extreme this companion is heading for, or null. Desertion
// needs the lower conduct, theft is the earlier, smaller break.
// (Old mutiny below conduct 12 is not ported; desertion covers it.)
export function extremeKind(
  conduct: ConductState, input: ExtremeInputs,
): CrisisKind | null {
  const risk = extremeRisk(conduct, input);
  const { rel } = input;
  if (conduct.score < 12 && risk >= 55 && (rel.grievance >= 50 || rel.bond <= 30)) {
    return "mutiny";
  }
  if (conduct.score < 20 && risk >= 50 && (rel.grievance >= 40 || rel.bond <= 35)) {
    return "desertion";
  }
  if (conduct.score < 30 && risk >= 42 && rel.grievance >= 35 &&
      (input.heroSuppliesMore || input.hunger < 40)) {
    return "theft";
  }
  return null;
}
