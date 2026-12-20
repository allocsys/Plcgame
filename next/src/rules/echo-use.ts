// What the echo bank does for the next host (ECHOES-2): hints, never free
// skills. A thought on a domain the voice has banked lands easier (a fit
// bonus) and costs less strain; a Hunch or Insight there clicks sooner;
// and what the voice learned about food comes back at half strength, to be
// confirmed or overridden by his own tries. Leaf: numbers and pure
// functions; sim/echo-use.ts applies them.

import { actionDef } from "./actions.ts";
import { ECHO_DOMAINS, echoLevel } from "./echo-bank.ts";
import type { EchoDomain } from "./echo-bank.ts";
import { SOURCES } from "./food-sources.ts";
import { MEMORY_CAP } from "./forage-memory.ts";
import type { ForageMemory } from "./forage-memory.ts";
import { gatedDef } from "./hunch.ts";
import type { NudgeAct } from "./mind.ts";

export const ECHO_FIT_STEP = 0.03; // fit added per echo level (at most 5 levels)
export const ECHO_STRAIN_STEP = 0.04; // strain share saved per echo level
export const ECHO_FOOD_SHARE = 0.5; // share of the banked food memory a new host starts with
export const FOLD_KEEP = 0.5; // share of the banked score kept when a new try is folded in
const FOOD_MIN = 0.1; // an inherited memory fainter than this is not worth keeping

export function domainOfSkill(skill: unknown): EchoDomain | null {
  return ECHO_DOMAINS.find((d) => d === skill) ?? null;
}

// The echo domain a thought is about, or null (go, sleep, invite, and
// acts no domain covers). A recipe the voice can plant belongs to its
// own craft; any other recipe to crafting.
export function domainOfAct(act: NudgeAct): EchoDomain | null {
  if (act.t === "do" || act.t === "suggest") {
    return act.action ? domainOfSkill(actionDef(act.action)?.skill) : null;
  }
  if (act.t === "make") return domainOfSkill(gatedDef(act.recipe)?.skill ?? "crafting");
  return null;
}

export function echoFitBonus(bank: number | undefined): number {
  return ECHO_FIT_STEP * echoLevel(bank);
}

// x strain: 1 with no echo, down to 1 - 5 * ECHO_STRAIN_STEP at level 5.
export function echoStrainFactor(bank: number | undefined): number {
  return 1 - ECHO_STRAIN_STEP * echoLevel(bank);
}

// The new host's food memory: a half-strength copy of the voice's, as of
// `step`, without the memories too faint to matter.
export function inheritFood(food: ForageMemory, step: number): ForageMemory {
  const out: ForageMemory = {};
  for (const id of SOURCES) {
    const m = food[id];
    if (!m) continue;
    const score = m.score * ECHO_FOOD_SHARE;
    if (Math.abs(score) >= FOOD_MIN) out[id] = { score, at: step };
  }
  return out;
}

// Folds what the host learned since `since` into the voice's food memory:
// only entries he tried again after that moment count, so what he was
// born with from an earlier host is not folded back in.
export function foldFood(food: ForageMemory, host: ForageMemory, since: number, step: number): void {
  for (const id of SOURCES) {
    const m = host[id];
    if (!m || m.at <= since) continue;
    const kept = (food[id]?.score ?? 0) * FOLD_KEEP + m.score * (1 - FOLD_KEEP);
    food[id] = { score: Math.max(-MEMORY_CAP, Math.min(MEMORY_CAP, kept)), at: step };
  }
}
