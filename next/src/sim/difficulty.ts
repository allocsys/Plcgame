// The `difficulty` command (P8-2): the player sets how fast the host
// grows wary. A setting, so it needs no host and may change at any
// time. Returns a reject reason, or null.
import { difficultyOf } from "../rules/difficulty.ts";
import type { SimEvent } from "./events.ts";
import type { SimState } from "./state.ts";

export function applyDifficulty(state: SimState, level: unknown, _events: SimEvent[]): string | null {
  const next = difficultyOf(level);
  if (!next) return "unknown difficulty";
  state.parasite.difficulty = next;
  return null;
}
