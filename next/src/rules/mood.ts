// Mood, buffs and debuffs, full port of engine/character/mood.js
// (S6-T1 part B): bands, the named timed effects, recent-meal
// variety, and the target drivers (food, cover, weather, body,
// discoveries, signals, raft, company, rest). Pure data and
// arithmetic in old ticks; the sim converts steps and owns
// mutation. One modifiers table drives every mechanical effect:
// odds (added to a roll), pace (work time), drain (needs while
// awake), rest (sleep energy), wake, xp. Totals clamp to BOUNDS.

import { clamp } from "./bonds.ts";
import { ticksToSteps } from "./time-scale.ts";

export const MOOD_MAX_ACTIVE = 6;
export const MEAL_MEMORY_TICKS = 72;
export const MAX_MEALS = 8;

export interface MoodFx {
  odds: number; pace: number; drain: number;
  rest: number; wake: number; xp: number;
}
const BOUNDS: Readonly<Record<keyof MoodFx, [number, number]>> = {
  odds: [-0.08, 0.08], pace: [0.85, 1.2], drain: [0.8, 1.25],
  rest: [0.7, 1.25], wake: [-0.15, 0.15], xp: [0.7, 1.3],
};
const KEYS = Object.keys(BOUNDS) as (keyof MoodFx)[];
const MUL: readonly (keyof MoodFx)[] = ["pace", "drain", "rest", "xp"];

export interface MoodBandFx { kind: string; under: number; fx: Partial<MoodFx> }
export const MOOD_BAND_FX: readonly MoodBandFx[] = [
  { kind: "despairing", under: 20, fx: { odds: -0.04, pace: 1.1, drain: 1.08, rest: 0.9, wake: -0.08, xp: 0.85 } },
  { kind: "low", under: 40, fx: { odds: -0.02, pace: 1.05, drain: 1.04, rest: 0.95, wake: -0.04, xp: 0.95 } },
  { kind: "steady", under: 60, fx: {} },
  { kind: "hopeful", under: 80, fx: { odds: 0.02, pace: 0.97, drain: 0.97, rest: 1.03, wake: 0.03, xp: 1.05 } },
  { kind: "elated", under: 101, fx: { odds: 0.035, pace: 0.94, drain: 0.94, rest: 1.06, wake: 0.05, xp: 1.1 } },
];
export const moodBandFx = (mood: number): MoodBandFx =>
  MOOD_BAND_FX.find((b) => mood < b.under) ?? (MOOD_BAND_FX[MOOD_BAND_FX.length - 1] as MoodBandFx);

export interface EffectDef {
  label: string; good: boolean; durTicks: number; opposite?: string;
  mood: number; fx: Partial<MoodFx>; avoid?: readonly string[];
  why: string; gain: string; end: string;
}
// The old EFFECTS table, unchanged (durations in old ticks).
export const EFFECTS: Readonly<Record<string, EffectDef>> = {
  wellFed: { label: "well-fed", good: true, durTicks: 24, mood: 3, fx: { odds: 0.02, pace: 0.97, drain: 0.9, rest: 1.05, xp: 1.05 }, why: "a varied, cooked meal: better odds, quicker work, slower hunger", gain: "A proper meal leaves you well-fed.", end: "The well-fed feeling fades." },
  rested: { label: "rested", good: true, durTicks: 24, opposite: "sore", mood: 3, fx: { odds: 0.02, pace: 0.96, drain: 0.95, wake: 0.05, xp: 1.1 }, why: "a good sleep under cover: better odds, quicker work, learns faster", gain: "You wake rested.", end: "The rested feeling wears off." },
  inspired: { label: "inspired", good: true, durTicks: 48, opposite: "homesick", mood: 6, fx: { odds: 0.03, pace: 0.96, xp: 1.15 }, why: "a discovery or a lesson mastered: better odds, quicker work, learns much faster", gain: "The find leaves you inspired.", end: "The inspiration fades." },
  hopeful: { label: "hopeful", good: true, durTicks: 72, opposite: "lonely", mood: 6, fx: { odds: 0.02, pace: 0.97, drain: 0.95, rest: 1.05, wake: 0.05 }, why: "a barge built or a good dream: better odds, slower drain, better rest, wakes easier", gain: "Hope steadies you.", end: "The hope fades." },
  warmed: { label: "warmed", good: true, durTicks: 12, opposite: "chilled", mood: 2, fx: { odds: 0.01, pace: 0.98, rest: 1.05, wake: 0.02 }, why: "time by the fire: a little quicker, better rest", gain: "The fire warms you through.", end: "The warmth from the fire fades." },
  homesick: { label: "homesick", good: false, durTicks: 48, opposite: "inspired", mood: -6, fx: { odds: -0.02, pace: 1.05, rest: 0.9, xp: 0.9 }, why: "raw monotony or a storm night in the open: worse odds, slower work, poor rest", gain: "Homesickness settles over you.", end: "The homesickness lifts." },
  chilled: { label: "chilled", good: false, durTicks: 12, opposite: "warmed", mood: -4, fx: { odds: -0.02, pace: 1.06, drain: 1.05, rest: 0.9 }, why: "cold and wet through: worse odds, slower work, tires faster", gain: "The cold gets into your bones: you are chilled.", end: "You shake off the chill." },
  restless: { label: "restless", good: false, durTicks: 24, mood: -4, fx: { odds: -0.01, pace: 1.03, xp: 0.95 }, why: "days without doing anything for his dream: a little worse odds, slower work, learns slower", gain: "Restlessness gnaws at you.", end: "The restlessness settles." },
  headache: { label: "headache", good: false, durTicks: 8, mood: -3, fx: {}, why: "the weight of a borrowed thought: it drags at his spirits", gain: "Your head aches.", end: "Your head clears." },
  pounding: { label: "pounding head", good: false, durTicks: 8, mood: -6, fx: {}, why: "his head pounds: he is low and clumsy", gain: "Your head is pounding.", end: "The pounding eases." },
  feverish: { label: "feverish", good: false, durTicks: 24, mood: -5, avoid: ["hunt"], fx: {}, why: "illness burning: it weighs on spirits and he will not choose a hunt", gain: "You feel feverish.", end: "The fever breaks." },
  sore: { label: "sore", good: false, durTicks: 24, opposite: "rested", mood: -3, avoid: ["hunt"], fx: { odds: -0.02, pace: 1.07, drain: 1.03, rest: 0.95, wake: -0.03 }, why: "hurt or a night on bare ground: worse odds, slower work, will not choose a hunt", gain: "You are sore all over.", end: "The soreness eases." },
  remembered: { label: "remembered", good: true, durTicks: 48, opposite: "lonely", mood: 4, fx: { odds: 0.02, xp: 1.1 }, why: "respects paid at a predecessor's grave: better odds, learns faster", gain: "You carry their lesson with you: remembered.", end: "The remembered lesson settles into habit." },
  lonely: { label: "lonely", good: false, durTicks: 24, opposite: "hopeful", mood: -5, fx: { odds: -0.01, pace: 1.04, rest: 0.9, xp: 0.9 }, why: "days alone with nothing to hope for: slower work, poor rest, learns slower", gain: "The loneliness of the island weighs on you.", end: "The loneliness eases for now." },
};
export const effectDef = (kind: string): EffectDef | undefined =>
  Object.hasOwn(EFFECTS, kind) ? EFFECTS[kind] : undefined;

export interface EffectState { kind: string; untilStep: number }
export interface MealState { kind: string; atStep: number }

export const activeEffects = (
  effects: readonly EffectState[] | undefined, step: number,
): EffectState[] => (effects ?? []).filter((e) => effectDef(e.kind) && e.untilStep > step);
export const hasEffect = (
  effects: readonly EffectState[] | undefined, step: number, kind: string,
): boolean => activeEffects(effects, step).some((e) => e.kind === kind);
export const effectAvoids = (
  effects: readonly EffectState[] | undefined, step: number, act: string,
): boolean => activeEffects(effects, step)
  .some((e) => effectDef(e.kind)?.avoid?.includes(act));

// The one modifiers table, summed: band first, then each active
// effect, clamped (old modifiers()).
export function moodModifiers(
  mood: number, effects: readonly EffectState[] | undefined, step: number,
): MoodFx {
  const out = {} as MoodFx;
  for (const k of KEYS) out[k] = MUL.includes(k) ? 1 : 0;
  const parts = [moodBandFx(mood).fx,
    ...activeEffects(effects, step).map((e) => (effectDef(e.kind) as EffectDef).fx)];
  for (const fx of parts) {
    for (const k of KEYS) {
      const v = fx[k];
      if (v !== undefined) out[k] = MUL.includes(k) ? out[k] * v : out[k] + v;
    }
  }
  for (const k of KEYS) out[k] = clamp(out[k], BOUNDS[k][0], BOUNDS[k][1]);
  return out;
}

// One modifier only, same band-then-effects order and clamp as
// moodModifiers: the per-step needs loop reads drain/rest for
// every actor and must not build the whole table each time.
export function moodModifier(
  mood: number, effects: readonly EffectState[] | undefined,
  step: number, key: keyof MoodFx,
): number {
  const mul = MUL.includes(key);
  let out = mul ? 1 : 0;
  const band = moodBandFx(mood).fx[key];
  if (band !== undefined) out = mul ? out * band : out + band;
  for (const e of effects ?? []) {
    const def = effectDef(e.kind);
    if (!def || e.untilStep <= step) continue;
    const v = def.fx[key];
    if (v !== undefined) out = mul ? out * v : out + v;
  }
  return clamp(out, BOUNDS[key][0], BOUNDS[key][1]);
}

// Grant an effect (old grant): same kind refreshes, its opposite
// is cancelled either way round, at most MOOD_MAX_ACTIVE run (a
// new one pushes out whichever had least time left). The gain
// line only when it is new, so refreshing never spams the log.
export function grantEffect(
  effects: readonly EffectState[] | undefined, kind: string, step: number,
  durTicks?: number,
): { effects: EffectState[]; notes: string[] } {
  const def = effectDef(kind);
  if (!def) return { effects: [...(effects ?? [])], notes: [] };
  const had = hasEffect(effects, step, kind);
  let list = activeEffects(effects, step).filter((e) =>
    e.kind !== kind && e.kind !== def.opposite &&
    effectDef(e.kind)?.opposite !== kind);
  if (list.length >= MOOD_MAX_ACTIVE) {
    list = [...list].sort((a, b) => b.untilStep - a.untilStep)
      .slice(0, MOOD_MAX_ACTIVE - 1);
  }
  const untilStep = step + ticksToSteps(durTicks ?? def.durTicks);
  return {
    effects: [...list, { kind, untilStep }].sort((a, b) => a.untilStep - b.untilStep),
    notes: had ? [] : [def.gain],
  };
}

// Drop effects whose time is up; expiry lines for the log.
export function expireEffects(
  effects: readonly EffectState[] | undefined, step: number,
): { effects: EffectState[]; notes: string[] } {
  const list = effects ?? [];
  const gone = list.filter((e) => effectDef(e.kind) && e.untilStep <= step);
  return {
    effects: activeEffects(list, step),
    notes: gone.map((e) => (effectDef(e.kind) as EffectDef).end),
  };
}

// Recent meals (old meals/variety/ate): remembered three days,
// variety is distinct kinds. A combined meal well-feds on its
// own; otherwise a varied table, or cooked/dried after something
// else, is a proper meal; raw or single-food monotony homesicks.
export const recentMeals = (
  meals: readonly MealState[] | undefined, step: number,
): MealState[] => (meals ?? []).filter((m) =>
  step - m.atStep <= ticksToSteps(MEAL_MEMORY_TICKS));
export const mealVariety = (
  meals: readonly MealState[] | undefined, step: number,
): number => new Set(recentMeals(meals, step).map((m) => m.kind)).size;

const COOKED_KINDS = ["cooked", "dried", "stew", "soup", "trailmix", "jam", "salted", "bread"];
const RAW_KINDS = ["fish", "meat", "crab", "eggs"];

export function mealAfter(
  meals: readonly MealState[] | undefined, kind: string, step: number,
  wellFedTicks?: number,
): { meals: MealState[]; grants: { kind: string; durTicks?: number }[] } {
  const next = [...recentMeals(meals, step), { kind, atStep: step }].slice(-MAX_MEALS);
  const kinds = new Set(next.map((m) => m.kind));
  const grants: { kind: string; durTicks?: number }[] = [];
  if (wellFedTicks) grants.push({ kind: "wellFed", durTicks: wellFedTicks });
  else if (kinds.size >= 3 || (COOKED_KINDS.includes(kind) && kinds.size >= 2)) {
    grants.push({ kind: "wellFed" });
  }
  const rawOnly = next.length >= 4 && next.every((m) => RAW_KINDS.includes(m.kind));
  const sameOnly = next.length >= 5 && kinds.size === 1;
  if (rawOnly || sameOnly) grants.push({ kind: "homesick" });
  return { meals: next, grants };
}

// Where mood is heading, and why (old target()): only the drivers
// that count right now, biggest first. ctx carries what the sim
// knows; grit (willpower) damps the bad news.
export interface MoodTargetContext {
  weather: string; sheltered?: boolean; hut?: boolean; bed?: boolean;
  fire?: boolean; discoveries?: number; raft?: number;
  day: number; party: number; dog?: boolean; dogName?: string;
  bond?: number; grievance?: number; sharedMeal?: boolean; conduct?: number;
  losses?: number; restQ?: number; grit?: number;
  traits: readonly string[]; injury: number; illness: number;
  needs: { hunger: number; thirst: number; warmth: number; energy: number };
  meals?: readonly MealState[]; effects?: readonly EffectState[]; step: number;
}
const SKY: Readonly<Record<string, number>> = {
  calm: 8, clear: 4, overcast: 0, fog: -6, drizzle: -3, rain: -5,
  heat: -6, cold: -5, storm: -10, thunder: -11,
};

export function moodTargetFull(ctx: MoodTargetContext): {
  target: number; drivers: { label: string; delta: number }[];
} {
  const drivers: { label: string; delta: number }[] = [];
  const add = (label: string, delta: number): void => {
    if (delta) drivers.push({ label, delta: Math.round(delta * 10) / 10 });
  };
  const recent = recentMeals(ctx.meals, ctx.step);
  const kinds = new Set(recent.map((m) => m.kind));
  if (recent.length) {
    add(kinds.size >= 4 ? "varied food" : kinds.size === 3 ? "some variety in food"
      : kinds.size === 2 ? "a little variety in food" : "the same food over and over",
    kinds.size >= 4 ? 9 : kinds.size === 3 ? 6 : kinds.size === 2 ? 2 : -6);
    if (recent.some((m) => COOKED_KINDS.includes(m.kind))) add("cooked or dried food", 3);
    else if (recent.every((m) => RAW_KINDS.includes(m.kind))) add("nothing but raw food", -4);
  }
  add(ctx.hut ? "a proper hut" : ctx.sheltered ? "a roof over his head"
    : ctx.bed ? "a bed of leaves" : "no cover",
  ctx.hut ? 10 : ctx.sheltered ? 6 : ctx.bed ? 4 : -3);
  if (ctx.bed && ctx.sheltered) add(ctx.hut ? "a bed in the hut" : "a bed under cover", 3);
  if (ctx.fire) add("a fire burning", 4);
  const sky = SKY[ctx.weather] ?? 0;
  add(`the weather (${ctx.weather})`,
    sky < 0 && ctx.hut ? sky / 4 : sky < 0 && ctx.sheltered ? sky / 2 : sky);
  if (ctx.injury) add("injury", -6 * ctx.injury);
  if (ctx.illness) add("illness", -7 * ctx.illness);
  if (ctx.discoveries) add("places found", Math.min(9, 3 * ctx.discoveries));
  if (ctx.raft) {
    add(ctx.raft >= 1 ? "a barge ready on the shore" : "a barge taking shape",
      Math.round(8 * Math.min(1, ctx.raft)));
  }
  const alone = ctx.dog || ctx.party > 1
    ? 0 : Math.min(12, Math.max(0, ctx.day - 2) * 1.5);
  if (alone) {
    const hopeful = hasEffect(ctx.effects, ctx.step, "hopeful") ||
      hasEffect(ctx.effects, ctx.step, "inspired");
    add("days alone", hopeful ? -alone / 2 : -alone);
  }
  if (ctx.dog) add(`company (${ctx.dogName ?? "the dog"})`, 8);
  if (ctx.party > 1) {
    add("company", 6);
    if (ctx.bond !== undefined) {
      add(ctx.bond >= 50 ? "trust in the party" : "a strained party",
        clamp((ctx.bond - 50) / 5, -10, 10));
    }
    if (ctx.grievance) add("grievances held", -Math.min(10, ctx.grievance / 4));
    if (ctx.sharedMeal) add("meals shared", 4);
    if (ctx.conduct !== undefined) {
      add(ctx.conduct >= 50 ? "a fair leader" : "an unfair leader",
        clamp((ctx.conduct - 50) / 10, -5, 5));
    }
    if (ctx.traits.includes("loyal")) add("loyalty", 2);
    if (ctx.traits.includes("wary")) add("wariness", -2);
    if (ctx.traits.includes("proud") && (ctx.grievance ?? 0) > 15) add("wounded pride", -3);
  }
  if (ctx.losses) add("companions lost", -Math.min(16, 8 * ctx.losses));
  if (ctx.restQ !== undefined) {
    add(ctx.restQ >= 1 ? "a good last rest" : ctx.restQ >= 0.75 ? "a fair last rest"
      : "a rough last rest", ctx.restQ >= 1 ? 6 : ctx.restQ >= 0.75 ? 2 : -6);
  }
  for (const [k, label] of [["hunger", "hunger"], ["thirst", "thirst"],
    ["warmth", "the cold"], ["energy", "tiredness"]] as const) {
    const v = ctx.needs[k];
    add(label, v < 20 ? -6 : v < 35 ? -3 : 0);
  }
  for (const e of activeEffects(ctx.effects, ctx.step)) {
    add((effectDef(e.kind) as EffectDef).label, (effectDef(e.kind) as EffectDef).mood);
  }
  const grit = ctx.grit !== undefined ? clamp(ctx.grit, 0.5, 1.5) : 1;
  const total = 50 + drivers.reduce((n, d) => n + (d.delta < 0 ? d.delta * grit : d.delta), 0);
  return {
    target: clamp(total, 0, 100),
    drivers: drivers.sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta)),
  };
}

// Saved effects/meals, validated (old cleanEffects/cleanMeals):
// unknown kinds, run-out and opposite pairs (later expiry wins)
// drop; meals cap and age out. Steps, not ticks.
export function cleanEffects(value: unknown, step: number): EffectState[] {
  const seen = new Map<string, number>();
  for (const e of Array.isArray(value) ? value : []) {
    if (!e || typeof e !== "object") continue;
    const { kind, untilStep } = e as Record<string, unknown>;
    if (typeof kind !== "string" || !effectDef(kind)) continue;
    if (!Number.isInteger(untilStep) || (untilStep as number) <= step) continue;
    const until = Math.min(untilStep as number,
      step + ticksToSteps((effectDef(kind) as EffectDef).durTicks));
    if (!seen.has(kind) || (seen.get(kind) as number) < until) seen.set(kind, until);
  }
  for (const [kind, until] of [...seen]) {
    const opp = effectDef(kind)?.opposite;
    if (opp && seen.has(opp) && (seen.get(opp) as number) >= until) seen.delete(kind);
  }
  return [...seen].map(([kind, untilStep]) => ({ kind, untilStep }))
    .sort((a, b) => b.untilStep - a.untilStep).slice(0, MOOD_MAX_ACTIVE)
    .sort((a, b) => a.untilStep - b.untilStep);
}
export function cleanMeals(value: unknown, step: number): MealState[] {
  return (Array.isArray(value) ? value : [])
    .filter((m): m is MealState => !!m && typeof m === "object" &&
      typeof (m as MealState).kind === "string" &&
      Number.isInteger((m as MealState).atStep) &&
      (m as MealState).atStep <= step &&
      step - (m as MealState).atStep <= ticksToSteps(MEAL_MEMORY_TICKS))
    .map((m) => ({ kind: m.kind, atStep: Math.max(0, m.atStep) }))
    .slice(-MAX_MEALS);
}

// Rows for the character sheet: label, steps left, what it does.
export const effectReport = (
  effects: readonly EffectState[] | undefined, step: number,
): { kind: string; label: string; good: boolean; leftSteps: number; why: string }[] =>
  activeEffects(effects, step).map((e) => {
    const def = effectDef(e.kind) as EffectDef;
    return { kind: e.kind, label: def.label, good: def.good,
      leftSteps: e.untilStep - step, why: def.why };
  });
