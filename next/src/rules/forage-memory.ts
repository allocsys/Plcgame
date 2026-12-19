// What each food source gave him (FORAGE-3): a short, fading memory of
// whether fishing, hunting, a garden... worked or let him down. Pure
// numbers. A success adds to a source's score, a failure takes away; the
// score halves every HALF_LIFE_DAYS, so an old failure is forgiven. The
// fit of a source in rules/food-sources.ts gets MEMORY_WEIGHT per point.

import type { SourceId } from "./food-sources.ts";
import { SOURCES } from "./food-sources.ts";
import { STEPS_PER_DAY } from "./time-scale.ts";

export interface SourceMemory {
  score: number; // signed, as of step `at`
  at: number;
}
export type ForageMemory = Partial<Record<SourceId, SourceMemory>>;

export const MEMORY_CAP = 3; // most a source can be trusted or distrusted
export const MEMORY_WEIGHT = 3; // fit points per memory point
export const HALF_LIFE_DAYS = 3;

// The score now: what was remembered, faded by the days since.
export function memoryScore(memory: ForageMemory, id: SourceId, step: number): number {
  const m = memory[id];
  if (!m) return 0;
  const days = Math.max(0, step - m.at) / STEPS_PER_DAY;
  return m.score * Math.pow(0.5, days / HALF_LIFE_DAYS);
}

export function memoryFit(memory: ForageMemory, id: SourceId, step: number): number {
  return memoryScore(memory, id, step) * MEMORY_WEIGHT;
}

// One more try, worked or not.
export function remember(memory: ForageMemory, id: SourceId, worked: boolean, step: number): void {
  const now = memoryScore(memory, id, step) + (worked ? 1 : -1);
  memory[id] = { score: Math.max(-MEMORY_CAP, Math.min(MEMORY_CAP, now)), at: step };
}

// Old or damaged saves load as no memory at all.
export function cleanMemory(value: unknown): ForageMemory {
  const out: ForageMemory = {};
  if (typeof value !== "object" || value === null || Array.isArray(value)) return out;
  const raw = value as Record<string, unknown>;
  for (const id of SOURCES) {
    const m = raw[id];
    if (typeof m !== "object" || m === null) continue;
    const { score, at } = m as Record<string, unknown>;
    if (typeof score === "number" && Number.isFinite(score) && typeof at === "number" && Number.isFinite(at)) {
      out[id] = { score: Math.max(-MEMORY_CAP, Math.min(MEMORY_CAP, score)), at };
    }
  }
  return out;
}

// A strong memory shows in his words; a faint one stays quiet.
export function memoryWords(score: number): string {
  if (score >= 1) return "It has served us before.";
  if (score <= -1) return "It let me down last time, but I may try again.";
  return "";
}
