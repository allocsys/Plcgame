// The Log pane of the Voice sheet (PARASITE-UI): the last thoughts the voice
// sent and what he made of each, newest first, in plain words. Pure: state
// in, plain data out; it never changes state.
import { dayAtStep } from "../rules/time-scale.ts";
import type { ThoughtEntry, ThoughtOutcome } from "../rules/thought-log.ts";
import type { SimState } from "../sim/state.ts";

export type LogTone = "good" | "plain" | "bad";

export interface LogRow {
  day: string; // "Day 3"
  label: string; // what the voice sent: "Make rope"
  outcome: string; // what he did with it: "Took it"
  tone: LogTone;
  text: string; // what he thought in reply
}

export interface LogModel {
  rows: LogRow[]; // newest first
  summary: string; // "Took 5 of the last 9."
  empty: string; // shown when there are no rows
}

export const OUTCOME_WORDS: Readonly<Record<ThoughtOutcome, { label: string; tone: LogTone }>> = {
  taken: { label: "Took it", tone: "good" },
  later: { label: "Put it off", tone: "plain" },
  refused: { label: "Refused", tone: "bad" },
  pressing: { label: "Saw to himself first", tone: "plain" },
  wall: { label: "Too strained to hear", tone: "bad" },
  dropped: { label: "Let it go", tone: "plain" },
};

const PLAIN_LABELS: Readonly<Record<string, string>> = {
  go: "Head somewhere",
  do: "See to something",
  sleep: "Rest",
  suggest: "Ask a companion",
  invite: "Hear out the newcomer",
};

const spaced = (id: string): string => id.replace(/[_-]+/g, " ");

// What the voice sent, from the kind and what it named.
export function thoughtLabel(kind: string, detail: string | null): string {
  const named = detail === null ? null : spaced(detail);
  switch (kind) {
    case "make": return named ? `Make ${named}` : "Make something";
    case "use": return named ? `Use ${named}` : "Use something";
    case "insight": return named ? `Insight: ${named}` : "An insight";
    case "gift": return named ? `Gift: ${named}` : "A gift";
    case "hunch": return named ? `Hunch: ${named}` : "A hunch";
    default: return PLAIN_LABELS[kind] ?? spaced(kind);
  }
}

function rowOf(entry: ThoughtEntry): LogRow {
  const words = OUTCOME_WORDS[entry.outcome];
  return {
    day: `Day ${dayAtStep(entry.step)}`,
    label: thoughtLabel(entry.kind, entry.detail),
    outcome: words.label,
    tone: words.tone,
    text: entry.text,
  };
}

// A short key that changes whenever a thought is added, so an open sheet
// knows to rebuild (the log stops growing at LOG_MAX but its newest entry moves).
export function logKey(state: SimState): string {
  const log = state.parasite.log;
  const last = log.at(-1);
  return `${log.length}:${last ? `${last.step}:${last.kind}:${last.outcome}` : ""}`;
}

export function logModel(state: SimState): LogModel {
  const log = state.parasite.log;
  const taken = log.filter((e) => e.outcome === "taken").length;
  return {
    rows: log.map(rowOf).reverse(),
    summary: log.length === 0 ? "" : `He took ${taken} of the last ${log.length}.`,
    empty: "No thoughts sent yet. Whisper one and it will be noted here.",
  };
}
