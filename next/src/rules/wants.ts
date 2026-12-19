// Hero wants (FLOW-6a, plan.md 14.6 decision 6): the host has a dream and
// a fear, drawn once from his traits, background and stats. A thought that
// feeds the dream fits better; one that runs into the fear fits worse; left
// alone he leans toward the one and away from the other. Leaf module, pure:
// same input, same answer, no RNG.

import type { CharStats } from "./bonds.ts";
import { clamp } from "./bonds.ts";

export type DreamId = "craft" | "others" | "lookout";
export type FearId = "dark" | "water" | "predators";
export type WantKind = "dream" | "fear";

export interface Want {
  kind: WantKind;
  id: DreamId | FearId;
}

export const DREAMS: readonly DreamId[] = ["craft", "others", "lookout"];
export const FEARS: readonly FearId[] = ["dark", "water", "predators"];

export const WANT_LABEL: Readonly<Record<DreamId | FearId, string>> = {
  craft: "making things with his hands", others: "finding the others", lookout: "seeing further",
  dark: "the dark", water: "the water", predators: "what hunts at night",
};

// Fit shift for a thought that feeds the dream or meets the fear.
export const DREAM_FIT = 0.15;
export const FEAR_FIT = -0.2;
// Routine-work score shift when he is on his own.
export const DREAM_LEAN = 8;
export const FEAR_LEAN = -8;
// Scores at or above this are needs and urgent work: never leaned on.
export const LEAN_CEILING = 90;

export interface WantInput {
  traits: readonly string[];
  background: string;
  stats: CharStats;
  seed: number; // breaks ties between equals, stable per person
}

function best<T extends string>(ids: readonly T[], score: (id: T) => number, seed: number): T {
  const top = Math.max(...ids.map(score));
  const n = ids.length;
  const start = ((seed % n) + n) % n;
  for (let k = 0; k < n; k++) {
    const id = ids[(start + k) % n] as T;
    if (score(id) === top) return id;
  }
  return ids[0] as T;
}

const has = (input: WantInput, ...names: string[]): number => names.filter((n) => input.traits.includes(n)).length;
const bg = (input: WantInput, name: string, n: number): number => (input.background === name ? n : 0);

function dreamScore(input: WantInput, id: DreamId): number {
  const s = input.stats;
  switch (id) {
    case "craft": return (s.int - 3) + (s.dex - 3) + bg(input, "office", 2) + has(input, "proud");
    case "others": return has(input, "loyal") * 2 + has(input, "fairMinded") + bg(input, "castaway", 1);
    case "lookout": return has(input, "cautious") * 2 + has(input, "wary") + (s.intuition - 3);
  }
}

// A dream outside `skip`, the best fit for who he is; null when none is left.
export function drawDream(input: WantInput, skip: readonly DreamId[] = []): Want | null {
  const pool = DREAMS.filter((d) => !skip.includes(d));
  return pool.length === 0 ? null : { kind: "dream", id: best(pool, (id) => dreamScore(input, id), input.seed) };
}

// One dream and one fear, the best fit for who he is.
export function drawWants(input: WantInput): Want[] {
  const s = input.stats;
  const fear = best(FEARS, (id) => ({
    dark: has(input, "cautious", "wary") + (3 - s.will),
    water: bg(input, "castaway", 1) + (3 - s.endurance),
    predators: has(input, "wary") + (3 - s.strength) - bg(input, "hunter", 2),
  })[id], input.seed + 1);
  return [drawDream(input) as Want, { kind: "fear", id: fear }];
}

// What a thought or a job is, seen from a want's side.
export interface WantAct {
  t: string; // nudge kind ("make", "do", "go", "suggest") or "make"/"do" for a job
  action: string | null;
  targetKind: string | null;
  recipe: string | null;
  night: boolean;
  who?: number | null; // a thought that asks a companion (suggest)
}

const SAFE_AT_NIGHT: readonly string[] = ["sleep", "eat", "drink", "fill", "fire", "stoke", "cook", "treat", "boil"];

export function matches(want: Want, act: WantAct): boolean {
  const action = act.action;
  switch (want.id) {
    case "craft": return act.t === "make";
    case "others": return action === "search" || act.targetKind === "site";
    case "lookout":
      return act.recipe === "lookout" || action === "lookout" || action === "climb" || act.targetKind === "lookout";
    case "dark":
      return act.night && (act.t === "go" || (act.t === "do" && !(action !== null && SAFE_AT_NIGHT.includes(action))));
    case "water":
      return action === "fish" || (act.targetKind === "water" && action !== "drink" && action !== "fill");
    case "predators":
      return action === "hunt" || action === "search" || act.targetKind === "predator" || act.targetKind === "site";
  }
}

const shift = (want: Want): number => (want.kind === "dream" ? DREAM_FIT : FEAR_FIT);
const lean = (want: Want): number => (want.kind === "dream" ? DREAM_LEAN : FEAR_LEAN);

// His own idea of a nudge, moved by what he wants and fears.
export function adjustFit(wants: readonly Want[], act: WantAct, fit: number): number {
  let out = fit;
  for (const want of wants) if (matches(want, act)) out += shift(want);
  return clamp(out, 0, 1);
}

// Insight and Hunch: the dream they feed, if any (craft: crafting and every
// recipe; lookout: the lookout recipe).
export function revealWant(wants: readonly Want[], kind: "insight" | "hunch", key: string): Want | null {
  for (const want of wants) {
    if (want.kind !== "dream") continue;
    if (want.id === "craft" && (kind === "hunch" || key === "crafting")) return want;
    if (want.id === "lookout" && kind === "hunch" && key === "lookout") return want;
  }
  return null;
}
export function revealFit(wants: readonly Want[], kind: "insight" | "hunch", key: string, fit: number): number {
  return revealWant(wants, kind, key) ? clamp(fit + DREAM_FIT, 0, 1) : fit;
}

// Score change for a routine job when he is on his own.
export function leanOf(wants: readonly Want[], act: WantAct): number {
  let out = 0;
  for (const want of wants) if (matches(want, act)) out += lean(want);
  return out;
}

export const wantChip = (want: Want): string =>
  want.kind === "dream" ? `feeds his dream of ${WANT_LABEL[want.id]}` : `goes against his fear of ${WANT_LABEL[want.id]}`;

// Save backfill: junk drops; at most one dream and one fear.
export function cleanWants(value: unknown): Want[] {
  if (!Array.isArray(value)) return [];
  const out: Want[] = [];
  for (const entry of value) {
    if (typeof entry !== "object" || entry === null) continue;
    const raw = entry as Record<string, unknown>;
    const kind: WantKind | null = raw.kind === "dream" || raw.kind === "fear" ? raw.kind : null;
    if (!kind || out.some((w) => w.kind === kind)) continue;
    const ids: readonly string[] = kind === "dream" ? DREAMS : FEARS;
    const id = ids.find((x) => x === raw.id);
    if (id) out.push({ kind, id: id as Want["id"] });
  }
  return out;
}
