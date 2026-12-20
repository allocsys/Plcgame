// What the host has learned about each food source (FORAGE-5): the
// fading memory of rules/forage-memory.ts in plain words for the Voice
// sheet. Only a source that has clearly worked or let him down shows; a
// faint or forgotten one stays quiet. Pure: state in, plain data out; it
// never changes state.
import type { SourceId } from "../rules/food-sources.ts";
import { SOURCES } from "../rules/food-sources.ts";
import { memoryScore } from "../rules/forage-memory.ts";
import type { SimState } from "../sim/state.ts";

export const SHOW_AT = 0.5; // a memory fainter than this stays quiet
export const STRONG_AT = 2; // from here it is said with more weight

export const LABEL: Record<SourceId, string> = {
  farther: "Foraging farther out",
  fish: "Fishing",
  hunt: "Hunting",
  trap: "Trapping",
  garden: "The garden",
};

export interface FoodMemoryRow {
  id: SourceId;
  label: string;
  good: boolean; // worked for him (true) or let him down (false)
  text: string;
}

export interface FoodMemoryModel {
  hasHost: boolean;
  rows: FoodMemoryRow[]; // strongest memory first
}

function wordsFor(score: number): string {
  if (score >= STRONG_AT) return "has fed him well";
  if (score > 0) return "has worked for him";
  if (score <= -STRONG_AT) return "has let him down badly";
  return "has let him down";
}

export function foodMemoryModel(state: SimState): FoodMemoryModel {
  const host = state.actors[0];
  if (!host || host.dead || state.parasite.adrift) return { hasHost: false, rows: [] };
  const scored = SOURCES
    .map((id) => ({ id, score: memoryScore(host.mind.forage.memory, id, state.step) }))
    .filter((s) => Math.abs(s.score) >= SHOW_AT)
    .sort((a, b) => Math.abs(b.score) - Math.abs(a.score));
  return {
    hasHost: true,
    rows: scored.map((s) => ({
      id: s.id,
      label: LABEL[s.id],
      good: s.score > 0,
      text: `${LABEL[s.id]} ${wordsFor(s.score)}.`,
    })),
  };
}
