// The Discovery branch (plan.md section 8): once suspicion reaches
// Aware the host stops and speaks to the voice. The player picks one
// of four approaches, each offered or greyed by his character, and
// the sim rolls the outcome. Pure constants and pure formulas; the
// sim (sim/discovery.ts) owns the mutation and the one RNG draw.
import type { CharStats } from "./bonds.ts";
import { clamp } from "./bonds.ts";
import { taintLean } from "./taint.ts";
import { toneLean } from "./tone.ts";
import type { VoiceTone } from "./tone.ts";
import type { TaintShare } from "./taint.ts";
import { STEPS_PER_DAY, ticksToSteps } from "./time-scale.ts";

// How he stands toward the voice once he knows (plan.md section 8).
// Defined here so rules/mind.ts can import this file without a cycle.
export type MindPath = "none" | "partner" | "cowed" | "ally" | "hostile";
export const MIND_PATHS: readonly MindPath[] = ["none", "partner", "cowed", "ally", "hostile"];

export type Approach = "seduce" | "scare" | "soften" | "forget";
export const APPROACHES: readonly Approach[] = ["seduce", "scare", "soften", "forget"];

// The part of the host's mind that belongs to this branch.
export interface DiscoveryState {
  open: number | null; // step he spoke to the voice and waits for an answer
  helped: number; // thoughts that clearly helped him: the trust Soften needs
  forgets: number; // times he was made to forget (each repeat is weaker)
  lastFail: number | null; // step an approach last failed (Hostile retry clock)
  corruption: number; // Partner: rises daily, he demands more (0..100)
  resentment: number; // Cowed: rises daily, he may break (0..100)
  fed: number | null; // step the voice last gave him something (Partner)
  demanding: boolean; // Partner: he wants more, and listens less until fed
  lines: Record<string, string>; // director-written lines by LINE_KEYS, each used once
}

export function startDiscovery(): DiscoveryState {
  return { open: null, helped: 0, forgets: 0, lastFail: null, corruption: 0, resentment: 0, fed: null, demanding: false, lines: {} };
}

// Lines the director may replace in its normal turn call: what he says
// when he notices the voice, when no answer comes, and how he reacts when
// each approach works (win.*) or fails (lose.*). Plain text only; the sim
// still decides every outcome.
export const LINE_MAX_CHARS = 160;
export const LINE_KEYS: readonly string[] = [
  "open", "silence",
  ...APPROACHES.map((a) => `win.${a}`), ...APPROACHES.map((a) => `lose.${a}`),
];

// Unknown director output in, safe flat lines out. Accepts the nested
// shape the prompt asks for ({win: {seduce: ...}}) or the flat saved one.
export function cleanLines(raw: unknown): Record<string, string> {
  const out: Record<string, string> = {};
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return out;
  const rec = raw as Record<string, unknown>;
  for (const key of LINE_KEYS) {
    const [group, name] = key.split(".");
    const nested = name === undefined ? undefined : rec[group as string];
    const value = key in rec ? rec[key]
      : typeof nested === "object" && nested !== null && !Array.isArray(nested)
        ? (nested as Record<string, unknown>)[name as string] : undefined;
    if (typeof value !== "string") continue;
    const text = value.replace(/\s+/g, " ").trim();
    // eslint-disable-next-line no-control-regex
    if (!text || text.length > LINE_MAX_CHARS || /[\u0000-\u001f\u007f]/.test(text)) continue;
    out[key] = text;
  }
  return out;
}

// A thought that fits at least this well and is accepted counts as help.
export const HELPED_FIT = 0.6;
export const HELPED_MAX = 12;
export const SOFTEN_TRUST = 3; // helped thoughts Soften needs

export function helpedAfter(helped: number, fit: number): number {
  return fit >= HELPED_FIT ? Math.min(HELPED_MAX, helped + 1) : helped;
}

// He waits this long for an answer, then shrugs it off: the game
// never waits on the player.
export const DISCOVERY_WAIT_STEPS = ticksToSteps(3);
export const SILENCE_SUSPICION = 60;
export const HOUR_STEPS = ticksToSteps(1);
export const HOSTILE_RETRY_STEPS = STEPS_PER_DAY;
export const HOSTILE_PENALTY = 0.15; // every approach is harder against a Hostile host
export const HOSTILE_SUSPICION = 90; // a failure pins suspicion at least this high
export const FORGET_WEAKER = 0.12; // chance lost per earlier forget
export const FORGET_RESIDUE = 6; // residue a forget leaves behind
export const FAIL_MOOD = 8;
export const SCARE_MOOD = 10;
export const FORGET_MOOD = 3;
export const CHANCE_MIN = 0.05;
export const CHANCE_MAX = 0.95;

// Each hour at Aware the voice may be noticed. His intuition and
// intelligence decide how likely.
export function triggerChance(stats: CharStats): number {
  return clamp(0.35 + 0.08 * (stats.intuition - 3) + 0.06 * (stats.int - 3), 0.1, 0.9);
}

// How he stands once an approach has worked, and how that changes
// what he accepts and what a thought costs him.
export const APPROACH_PATH: Readonly<Record<Exclude<Approach, "forget">, MindPath>> = {
  seduce: "partner", scare: "cowed", soften: "ally",
};
export const PATH_ACCEPT: Readonly<Record<MindPath, number>> = {
  none: 0, partner: 0.15, cowed: 0.3, ally: 0.1, hostile: -0.25,
};
export const PATH_STRAIN: Readonly<Record<MindPath, number>> = {
  none: 1, partner: 1, cowed: 1, ally: 0.75, hostile: 1.25,
};
// Once he knows, the awareness stages no longer make him test thoughts.
export function knowsVoice(path: MindPath): boolean {
  return path === "partner" || path === "cowed" || path === "ally";
}

// What the sim tells the formulas about him; all plain data.
export interface Profile {
  stats: CharStats;
  traits: readonly string[];
  mood: number;
  strain: number;
  hurt: boolean; // injured or ill
  starving: boolean;
  exhausted: boolean;
  alone: boolean; // no companions
  night: boolean;
  bond: number; // companions' average bond to him, 0 when alone
  helped: number;
  forgets: number;
  hostile: boolean;
  taint?: TaintShare; // what the voice carries from earlier hosts (rules/taint.ts)
  tone?: VoiceTone | null; // the voice's tone, if chosen (rules/tone.ts)
}

export interface Assessment {
  approach: Approach;
  ok: boolean; // offered; false means greyed
  reason: string | null; // why it is greyed
  chance: number;
}

function bonus(on: boolean, amount: number): number {
  return on ? amount : 0;
}

// Greyed reason, or null when the approach is open to him.
function greyed(approach: Approach, p: Profile): string | null {
  const { will, intuition } = p.stats;
  const has = (trait: string): boolean => p.traits.includes(trait);
  switch (approach) {
    case "seduce":
      return will >= 5 && (has("fairMinded") || has("loyal")) ? "He is too principled to be tempted." : null;
    case "scare":
      return has("reckless") && will >= 4 ? "He fears nothing." : null;
    case "soften":
      return p.helped < SOFTEN_TRUST ? "He does not trust the voice yet." : null;
    case "forget":
      return intuition >= 5 && will >= 4 ? "His mind is too sharp to cloud." : null;
  }
}

function rawChance(approach: Approach, p: Profile): number {
  const { will, intuition, int } = p.stats;
  const has = (trait: string): boolean => p.traits.includes(trait);
  switch (approach) {
    case "seduce":
      return 0.4 + 0.06 * (3 - will) + bonus(has("proud"), 0.08) + bonus(has("reckless"), 0.06)
        - bonus(has("fairMinded"), 0.08) - bonus(has("loyal"), 0.05) + bonus(p.hurt, 0.1)
        + bonus(p.starving, 0.1) + bonus(p.mood < 35, 0.08);
    case "scare":
      return 0.4 + 0.07 * (3 - will) + bonus(p.alone, 0.08) + bonus(p.night, 0.06)
        + clamp(p.strain, 0, 100) * 0.001 + bonus(has("cautious"), 0.06) + bonus(has("wary"), 0.04)
        - bonus(has("reckless"), 0.08) - clamp(p.bond, 0, 100) * 0.0015;
    case "soften":
      return 0.35 + 0.05 * (int - 3) + bonus(has("fairMinded"), 0.08) + bonus(p.alone, 0.08)
        + bonus(has("pragmatic"), 0.07) - bonus(has("wary"), 0.1) - bonus(has("stubborn"), 0.06)
        + Math.min(0.15, Math.max(0, p.helped - SOFTEN_TRUST) * 0.03);
    case "forget":
      return 0.45 + bonus(p.exhausted, 0.15) - 0.05 * (intuition - 3) - 0.06 * (will - 3)
        - FORGET_WEAKER * p.forgets;
  }
}

export function assess(approach: Approach, p: Profile): Assessment {
  const reason = greyed(approach, p);
  const raw = rawChance(approach, p) - bonus(p.hostile, HOSTILE_PENALTY) + taintLean(p.taint, approach)
    + toneLean(p.tone ?? null, approach);
  return { approach, ok: reason === null, reason, chance: clamp(raw, CHANCE_MIN, CHANCE_MAX) };
}

// Once he knows (plan.md section 8, ongoing cost). Each fires at noon.
export const NOON_STEP = STEPS_PER_DAY / 2;
export const CORRUPT_DAY = 5; // Partner: corruption per day
export const TOUCHED_RESPECT = 1; // respect each companion loses per day
export const DEMAND_DAYS = 3; // days before a fresh Partner wants more
export const DEMAND_SHAVE = 40; // corruption that shaves a day off
export const RESENT_DAY = 4; // Cowed: resentment per day
export const COWED_MOOD_DAY = 3; // Cowed: mood lost per day
export const BREAK_FROM = 60; // resentment at which he may break
export const BREAK_MAX = 0.5;
export const BREAK_MOOD = 15; // mood a break costs him
export const BREAK_RELIEF = 30; // resentment a break lets out
export const RITUAL_HUNGER = 8; // Hostile: food lost per day to fasting
export const RITUAL_MIN_HUNGER = 30; // he does not fast below this

// A new path starts with a clean slate of ongoing costs.
export function clearCosts(disc: DiscoveryState): void {
  disc.corruption = 0;
  disc.resentment = 0;
  disc.fed = null;
  disc.demanding = false;
}

// Days he goes unfed before a Partner demands more; it shrinks as
// corruption grows. If it goes unmet for twice as long, he turns.
export function demandSteps(corruption: number): number {
  return STEPS_PER_DAY * Math.max(1, DEMAND_DAYS - Math.floor(clamp(corruption, 0, 100) / DEMAND_SHAVE));
}
export function turnSteps(corruption: number): number {
  return demandSteps(corruption) * 2;
}

// Chance per day that a resentful Cowed host breaks (panic, flight).
export function breakChance(resentment: number): number {
  return resentment < BREAK_FROM ? 0 : clamp((resentment - 50) / 100, 0, BREAK_MAX);
}

// A Partner who is owed something listens like an ordinary host.
export function effPath(path: MindPath, demanding: boolean): MindPath {
  return path === "partner" && demanding ? "none" : path;
}

export const TOUCHED_LINE = "The others whisper that he has been touched.";
export const DEMAND_LINE = "He wants more. \"Another gift, another secret. You owe me.\"";
export const TURN_LINE = "\"You promised me everything and gave me scraps. Get out!\"";
export const BREAK_LINE = "He breaks. He cries out, stumbles away from the camp and will not be spoken to.";
export const RITUAL_LINE = "He fasts and prays at the lookout, trying to purge the voice.";

// Template lines (the director may replace them in the normal turn
// call; these are the fallback).
export const OPEN_LINE = "He stops short. \"Someone is in my head. Who are you?\"";
export const SILENCE_LINE = "No answer comes. He shakes it off: it was nothing, he decides.";
export const WIN_LINE: Readonly<Record<Approach, string>> = {
  seduce: "He listens, and a hunger wakes in him. \"Show me what you can do.\"",
  scare: "He goes white and falls quiet. \"I will do as you say. Only leave me be.\"",
  soften: "He lets out a long breath. \"All this time you were helping. Then stay.\"",
  forget: "The thought slips from him like a dream on waking. He frowns, and goes back to work.",
};
export const LOSE_LINE: Readonly<Record<Approach, string>> = {
  seduce: "\"I want nothing from you. Get out of my head!\"",
  scare: "He steadies himself and glares at nothing. \"You do not frighten me. Get out!\"",
  soften: "\"A friend? You? No. You are a sickness, and I will cure it.\"",
  forget: "He shakes his head, hard. \"No. I remember. I remember everything. Get out!\"",
};

// Save backfill: junk drops, older saves load with nothing open.
export function cleanDiscovery(value: unknown): DiscoveryState {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return startDiscovery();
  const raw = value as Record<string, unknown>;
  const step = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
  const count = (v: unknown, max: number): number => clamp(Math.floor(step(v) ?? 0), 0, max);
  return {
    open: step(raw.open),
    helped: count(raw.helped, HELPED_MAX),
    forgets: count(raw.forgets, 99),
    lastFail: step(raw.lastFail),
    corruption: count(raw.corruption, 100),
    resentment: count(raw.resentment, 100),
    fed: step(raw.fed),
    demanding: raw.demanding === true,
    lines: cleanLines(raw.lines),
  };
}
