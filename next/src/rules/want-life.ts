// Wants come and go (FLOW-6b, plan.md 14.6 decision 6): a dream is fulfilled
// and a new one follows, and a dream left unfed turns him restless. Leaf
// module, pure: the sim keeps the state and writes the lines.

import { STEPS_PER_DAY } from "./time-scale.ts";
import { DREAMS } from "./wants.ts";
import type { DreamId } from "./wants.ts";

export const RENEW_DAYS = 3; // a fulfilled dream is replaced after this
export const IGNORE_DAYS = 5; // unfed this long: restless
export const CRAFT_LEVEL = 4; // the craft dream is done at this crafting level

export interface WantLife {
  fed: number | null; // last step he finished an act for his dream, null until first seen
  renewAt: number | null; // step a new dream is drawn, null when none is due
  done: DreamId[]; // dreams he has already lived out
}

export const startWantLife = (): WantLife => ({ fed: null, renewAt: null, done: [] });

export interface DreamFacts {
  craftLevel: number; // his crafting level now
  searched: boolean; // he finished searching a site this step
  lookoutStands: boolean; // a lookout stands in camp
}

export function dreamDone(id: DreamId, facts: DreamFacts): boolean {
  switch (id) {
    case "craft": return facts.craftLevel >= CRAFT_LEVEL;
    case "others": return facts.searched;
    case "lookout": return facts.lookoutStands;
  }
}

export const ignoredFor = (life: WantLife, step: number): boolean =>
  life.fed !== null && step - life.fed >= IGNORE_DAYS * STEPS_PER_DAY;

const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);

// Save backfill: an old or damaged save gets the default.
export function cleanWantLife(value: unknown): WantLife {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return startWantLife();
  const raw = value as Record<string, unknown>;
  return {
    fed: num(raw.fed),
    renewAt: num(raw.renewAt),
    done: Array.isArray(raw.done) ? DREAMS.filter((d, i, all) => (raw.done as unknown[]).includes(d) && all.indexOf(d) === i) : [],
  };
}
