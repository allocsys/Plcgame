// Director interface (plan.md 6.8, S5-T1): the story layer as a
// rare, non-blocking plugin. One call at dawn and one reserved for
// the first big event of the day return a small structured batch
// of beats plus optional narration. The game validates every beat
// (rules/beats.ts), schedules them on its own clock, and applies
// effects itself -- a director never sets numbers or outcomes, and
// the sim never awaits a promise. Providers (Claude, OpenAI,
// Gemini, local) land behind this interface in S5-T3; this chunk
// ships the fallback table as the only director, so the game is
// fully playable with no key and no network.

import type { BeatInput } from "../rules/beats.ts";

export type { BeatInput, BeatKind, BeatTriggerKind, ScheduledBeat } from "../rules/beats.ts";

export interface BeatBatch {
  beats: BeatInput[];
  // A line for the journal/message feed when the batch arrives.
  // Beats may also carry their own narration, shown when they fire.
  narration?: string;
  // Optional words for the Discovery branch (rules/discovery.ts
  // LINE_KEYS); only asked for while the host is near Aware. Unknown
  // data: the sim cleans it.
  discoveryLines?: unknown;
}

export type DirectorReason = "dawn" | "bigEvent";

export interface SummaryPartyMember {
  name: string;
  mood: number;
  hunger: number;
  thirst: number;
  warmth: number;
  energy: number;
  hp: number;
  asleep: boolean;
  dead: boolean;
}

// The capped summary a director plans from (director/summary.ts
// builds it from state). Plain data, size-capped, no raw state:
// the AI sees the island's story situation, not its internals.
export interface DirectorSummary {
  version: 1;
  reason: DirectorReason;
  // For reason "bigEvent": what just happened ("death",
  // "newcomer", "discovery", "ship", "takeover").
  bigEvent?: string;
  seed: number;
  day: number;
  step: number;
  season: string;
  weather: string;
  weatherSign: string;
  partySize: number;
  party: SummaryPartyMember[];
  // Party-wide item totals, largest first, capped.
  stocks: Record<string, number>;
  foodTotal: number;
  newcomerWaiting: boolean;
  // The host may soon notice the voice: the prompt then asks for
  // discoveryLines in this same call.
  discoveryNear?: true;
  dog: string;
  fireLit: boolean;
  shipSightings: number;
  recentEvents: string[];
  // Rolling story memory line (director/memory.ts), capped.
  memory?: string;
}

export interface Director {
  readonly name: string;
  plan(summary: DirectorSummary): Promise<BeatBatch>;
  // Optional free-form say: narration for the player's line.
  // Absent (fallback table) = the line is journaled as-is.
  say?(text: string, summary: DirectorSummary): Promise<string>;
}
