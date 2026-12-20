// The thought log (PARASITE-UI, PUI-3): a short saved history of the
// thoughts the voice sent the host and what he made of each. A ring buffer
// on state.parasite.log, newest last. Pure data and clean-up here;
// sim/thought-log.ts writes it, ui/log-model.ts reads it.
import type { NudgeAct } from "./mind.ts";

// What became of a thought.
export type ThoughtOutcome =
  | "taken" // he took it as his own and acts on it
  | "later" // he put it off
  | "refused" // he turned it down
  | "pressing" // a need of his own came first
  | "wall" // too strained to hear anything
  | "dropped"; // a put-off thought he never followed

export const THOUGHT_OUTCOMES: readonly ThoughtOutcome[] = ["taken", "later", "refused", "pressing", "wall", "dropped"];

export interface ThoughtEntry {
  step: number; // when it was sent
  kind: string; // the nudge kind: go, do, make, use, sleep, suggest, invite, insight, gift, hunch
  detail: string | null; // the recipe, item, skill or stat the thought named
  outcome: ThoughtOutcome;
  text: string; // what he thought in reply
}

export const LOG_MAX = 30; // entries kept; the oldest are forgotten
const TEXT_MAX = 120;
const KIND_MAX = 16;
const DETAIL_MAX = 40;

// The recipe or item an act names, if it names one.
export function detailOf(act: NudgeAct): string | null {
  return act.t === "make" ? act.recipe : act.t === "use" ? act.item : null;
}

export function pushThought(log: ThoughtEntry[], entry: ThoughtEntry): void {
  log.push(entry);
  if (log.length > LOG_MAX) log.splice(0, log.length - LOG_MAX);
}

function cleanEntry(value: unknown): ThoughtEntry | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  const raw = value as Record<string, unknown>;
  const outcome = THOUGHT_OUTCOMES.find((o) => o === raw.outcome);
  if (typeof raw.step !== "number" || !Number.isFinite(raw.step) || raw.step < 0) return null;
  if (typeof raw.kind !== "string" || raw.kind.length === 0 || raw.kind.length > KIND_MAX) return null;
  if (typeof raw.text !== "string" || raw.text.length === 0 || !outcome) return null;
  const detail = typeof raw.detail === "string" && raw.detail.length > 0 && raw.detail.length <= DETAIL_MAX
    ? raw.detail : null;
  return { step: Math.floor(raw.step), kind: raw.kind, detail, outcome, text: raw.text.slice(0, TEXT_MAX) };
}

// Save backfill: older saves have no log, junk entries drop.
export function cleanThoughtLog(value: unknown): ThoughtEntry[] {
  if (!Array.isArray(value)) return [];
  const log: ThoughtEntry[] = [];
  for (const item of value) {
    const entry = cleanEntry(item);
    if (entry) log.push(entry);
  }
  return log.slice(-LOG_MAX);
}
