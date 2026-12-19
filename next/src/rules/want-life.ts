// Wants come and go (FLOW-6b, plan.md 14.6 decision 6): a dream is fulfilled
// and a new one follows, a dream left unfed turns him restless, and a
// companion who keeps taking his work earns a grudge. Leaf module, pure:
// the sim keeps the state and writes the lines.

import { clamp } from "./bonds.ts";
import { STEPS_PER_DAY } from "./time-scale.ts";
import { DREAMS } from "./wants.ts";
import type { DreamId, WantAct } from "./wants.ts";

export const RENEW_DAYS = 3; // a fulfilled dream is replaced after this
export const IGNORE_DAYS = 5; // unfed this long: restless
export const CRAFT_LEVEL = 4; // the craft dream is done at this crafting level
export const STEAL_COUNT = 2; // steals by one companion that make a grudge...
export const STEAL_WINDOW_DAYS = 2; // ...inside this long
export const GRUDGE_DAYS = 4;
export const GRUDGE_FIT = -0.2;
// Acts that take a thing off the land: only these count as taking his work.
export const TAKING_ACTS: readonly string[] = ["fish", "hunt", "forage", "chop", "gather", "dig", "harvest", "collect"];

export interface Grudge { who: number; until: number }
export interface Steals { who: number; count: number; first: number }
export interface WantLife {
  fed: number | null; // last step he finished an act for his dream, null until first seen
  renewAt: number | null; // step a new dream is drawn, null when none is due
  done: DreamId[]; // dreams he has already lived out
  grudge: Grudge | null;
  steals: Steals | null; // the running tally that can become a grudge
}

export const startWantLife = (): WantLife => ({ fed: null, renewAt: null, done: [], grudge: null, steals: null });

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

// One more steal by `who` at `step`: the new tally, and whether it is now a grudge.
export function stealNext(prev: Steals | null, who: number, step: number): { steals: Steals | null; grudge: boolean } {
  const fresh = prev !== null && prev.who === who && step - prev.first <= STEAL_WINDOW_DAYS * STEPS_PER_DAY;
  const count = fresh ? (prev as Steals).count + 1 : 1;
  if (count >= STEAL_COUNT) return { steals: null, grudge: true };
  return { steals: { who, count, first: fresh ? (prev as Steals).first : step }, grudge: false };
}

// A thought that asks the one he is sore at fits worse.
export function grudgeFit(grudge: Grudge | null, act: WantAct, fit: number): number {
  return grudge !== null && act.t === "suggest" && act.who === grudge.who ? clamp(fit + GRUDGE_FIT, 0, 1) : fit;
}

const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);

// Save backfill: an old or damaged save gets the default.
export function cleanWantLife(value: unknown): WantLife {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return startWantLife();
  const raw = value as Record<string, unknown>;
  const g = raw.grudge as Record<string, unknown> | null | undefined;
  const s = raw.steals as Record<string, unknown> | null | undefined;
  const who = g ? num(g.who) : null;
  const until = g ? num(g.until) : null;
  const sw = s ? num(s.who) : null;
  const sc = s ? num(s.count) : null;
  const sf = s ? num(s.first) : null;
  return {
    fed: num(raw.fed),
    renewAt: num(raw.renewAt),
    done: Array.isArray(raw.done) ? DREAMS.filter((d, i, all) => (raw.done as unknown[]).includes(d) && all.indexOf(d) === i) : [],
    grudge: who !== null && until !== null ? { who, until } : null,
    steals: sw !== null && sc !== null && sf !== null ? { who: sw, count: sc, first: sf } : null,
  };
}
