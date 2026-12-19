// What he knows and has thought about the food around camp (FORAGE-AI).
// FORAGE-1: whether he has already pondered the thinning berries this
// spell, so the thought comes once and not every hour. Pure data and
// words; the pass that fires it is sim/forage-ponder.ts.

import type { SourceId } from "./food-sources.ts";
import { cleanMemory } from "./forage-memory.ts";
import type { ForageMemory } from "./forage-memory.ts";

export interface ForageMind {
  pondering: boolean; // the thinning berries are already on his mind
  memory: ForageMemory; // what each source gave him (FORAGE-3), fading
}

export function startForageMind(): ForageMind {
  return { pondering: false, memory: {} };
}

// Old saves have no forage mind: they start with a clear head.
export function cleanForageMind(value: unknown): ForageMind {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return startForageMind();
  const raw = value as Record<string, unknown>;
  return { pondering: raw.pondering === true, memory: cleanMemory(raw.memory) };
}

// How he opens the thought, by temperament.
export function ponderOpening(traits: readonly string[]): string {
  if (traits.includes("cautious")) return "The berries are thinning, and I would rather plan than scramble.";
  if (traits.includes("reckless")) return "The berries are nearly gone. Time for something bolder.";
  return "The berries near camp are running thin.";
}

// Where his mind goes, by the source that suits him best.
const LEAN: Record<SourceId, string> = {
  farther: "I could look for bushes farther out.",
  fish: "I know the water; I could fish.",
  hunt: "Game would feed us better; I could hunt.",
  trap: "A snare could feed us while I work.",
  garden: "A garden plot would keep us fed.",
};

// Where the lean is held back by a tool he cannot yet think how to make,
// he says so (the voice can plant that idea with a Hunch).
// A strong memory of the source (words from forage-memory) follows it.
export function ponderLine(
  traits: readonly string[], lean: SourceId, missing: string | null = null, past = "",
): string {
  const tail = missing ? ` If only I could think how to make a ${missing}.` : "";
  return `${ponderOpening(traits)} ${LEAN[lean]}${past ? ` ${past}` : ""}${tail}`;
}
