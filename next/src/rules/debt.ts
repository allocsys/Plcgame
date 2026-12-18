// Debt (plan.md 8c, P7e-3b). Once he knows about the voice (Ally or
// Partner) he may ask it what to do when he is hurt or low. The voice's
// answer is a favor: it builds debt, 0..100, which fades slowly. We can
// collect: one guaranteed-accept thought, no roll, paid for in debt,
// suspicion and mood. Collect too often and he sours, and in the end
// turns Hostile. Leaf: numbers and small formulas; the sim holds state.
import { ticksToSteps } from "./time-scale.ts";

export const DEBT_CAP = 100;
export const FAVOR_DEBT = 15; // debt a favor builds
export const DEBT_DECAY_DAY = 3; // debt lost each day
export const COLLECT_COST = 25; // debt one collection spends
export const COLLECT_SUSPICION = 10; // suspicion a collection adds
export const COLLECT_MOOD = 6; // mood a collection takes from him
export const SOUR_MAX = 9;
export const SOUR_HOSTILE = 3; // this many collections close together turn him Hostile
export const SOUR_FADE_DAY = 1; // souring fades by this each day
export const ASK_HP_SHARE = 0.5; // he asks when hurt below this share of his health
export const ASK_MOOD = 40; // ... or when his spirits are below this
export const ASK_WINDOW_STEPS = ticksToSteps(3); // an ask stays open this long

// Only things the voice can put in his head as an order: not revelations,
// sleep, hushing or inviting.
const COLLECTABLE: readonly string[] = ["go", "do", "make", "use", "suggest"];

export const collectable = (kind: string): boolean => COLLECTABLE.includes(kind);

// He knows what the voice is, so he can ask it and owe it.
export const knowsVoice = (path: string): boolean => path === "ally" || path === "partner";

// Is he in the kind of trouble that makes him ask? Junk reads as fine.
export function askNeeded(hpShare: number, mood: number): boolean {
  return hpShare < ASK_HP_SHARE || mood < ASK_MOOD;
}

const clampTo = (value: number, hi: number): number =>
  Number.isFinite(value) ? Math.min(hi, Math.max(0, value)) : 0;

export const debtAfterFavor = (debt: number): number =>
  clampTo((Number.isFinite(debt) ? debt : 0) + FAVOR_DEBT, DEBT_CAP);
export const debtAfterDay = (debt: number): number => clampTo(debt - DEBT_DECAY_DAY, DEBT_CAP);
export const debtAfterCollect = (debt: number): number => clampTo(debt - COLLECT_COST, DEBT_CAP);
export const sourAfterCollect = (sour: number): number => clampTo(sour + 1, SOUR_MAX);
export const sourAfterDay = (sour: number): number => clampTo(sour - SOUR_FADE_DAY, SOUR_MAX);

// Why a collection cannot be made, or null. kind is the nudge kind.
export function collectRefusal(
  input: { path: string; debt: number; asleep: boolean; kind: string },
): string | null {
  if (!knowsVoice(input.path)) return "he does not know the voice well enough to owe it";
  if (!collectable(input.kind)) return "the voice cannot collect on that kind of thought";
  if (input.asleep) return "he is asleep";
  if (!(input.debt >= COLLECT_COST)) return "he owes the voice too little to collect";
  return null;
}

// Collecting often enough turns him against the voice.
export const turnsHostile = (sour: number, path: string): boolean =>
  sour >= SOUR_HOSTILE && knowsVoice(path);

// Save backfill: junk drops to nothing.
export const cleanDebt = (value: unknown): number =>
  typeof value === "number" ? clampTo(value, DEBT_CAP) : 0;
export const cleanSour = (value: unknown): number =>
  typeof value === "number" ? Math.floor(clampTo(value, SOUR_MAX)) : 0;
export const cleanAsk = (value: unknown): number | null =>
  typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : null;
