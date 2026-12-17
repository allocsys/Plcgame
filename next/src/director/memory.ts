// Story memory (plan.md 6.8, S5-T4): the rolling summary a
// director prompt carries, derived deterministically from the
// journal already persisted in sim state -- no extra state, so
// saves/replays need nothing new and the memory can never drift
// from what the journal sheet shows. Older entries condense into
// an "earlier" line; the most recent beats/events and the
// player's own say-lines (decisions) stay verbatim. Everything
// is capped, however long the game runs. The old game's memory
// (engine/story/memory.js) kept bible/NPCs/facts the AI proposed;
// here the engine owns the record and the AI only reads it.

import type { SimState } from "../sim/state.ts";

export const MEMORY_MAX_CHARS = 600;
export const MEMORY_RECENT_MAX = 6;
export const MEMORY_DECISIONS_MAX = 4;
const LINE_MAX = 120;
const EARLIER_MAX = 280;

export interface StoryMemory {
  // One capped line for prompts and the journal sheet.
  line: string;
  // Recent journal lines, oldest first.
  recent: string[];
  // The player's say-lines, oldest first.
  decisions: string[];
}

const clip = (text: string, max: number): string =>
  text.length <= max ? text : `${text.slice(0, max - 1).trimEnd()}…`;

export function buildStoryMemory(state: SimState): StoryMemory {
  const journal = state.director?.journal ?? [];
  const recent = journal.slice(-MEMORY_RECENT_MAX)
    .map((entry) => clip(`Day ${entry.day}: ${entry.text}`, LINE_MAX));
  const decisions = journal.filter((entry) => entry.source === "say")
    .slice(-MEMORY_DECISIONS_MAX)
    .map((entry) => clip(entry.text, LINE_MAX));
  const older = journal.slice(0, Math.max(0, journal.length - MEMORY_RECENT_MAX));
  const parts: string[] = [];
  if (older.length) {
    const first = older[0] as (typeof older)[number];
    const last = older[older.length - 1] as (typeof older)[number];
    const span = first.day === last.day ? `Day ${first.day}` : `Days ${first.day}–${last.day}`;
    parts.push(clip(`Earlier (${span}): ${older.map((e) => e.text).join(" ")}`, EARLIER_MAX));
  }
  if (recent.length) parts.push(`Recent: ${recent.join(" ")}`);
  if (decisions.length) parts.push(`The castaway said: ${decisions.join(" | ")}`);
  return { line: clip(parts.join(" "), MEMORY_MAX_CHARS), recent, decisions };
}
