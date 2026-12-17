// Dreams, omens and morale milestones, ported from
// engine/character/dreams.js (S6-T1 part B). Pure data and
// selection: the sim feeds in the facts (true tomorrow, ship
// days, predator sign) and applies mood/effect results through
// rules/mood.ts. Every line is a local template; no LLM call is
// ever made for a dream or an omen. Seeded selection lives in
// sim/mood.ts so the same night always dreams the same.

import { clamp } from "./bonds.ts";

// ---- Milestones: firsts and thresholds, marked once ----
export interface MilestoneDef {
  label: string; hint: string; mood: number;
  effect: string; effectDurTicks: number; line: string;
}
export const MILESTONES: Readonly<Record<string, MilestoneDef>> = {
  fire: { label: "First fire lit", hint: "Light your first campfire", mood: 5, effect: "inspired", effectDurTicks: 24, line: "Milestone: your first fire catches and holds. The island feels less empty with a hearth in it." },
  shelter: { label: "First shelter raised", hint: "Build your first shelter", mood: 5, effect: "inspired", effectDurTicks: 24, line: "Milestone: a roof of your own making. Rain can do its worst up there now." },
  hut: { label: "First hut built", hint: "Upgrade a shelter to a hut", mood: 8, effect: "inspired", effectDurTicks: 48, line: "Milestone: walls, a hide door, a proper roof. This is a home now, however rough." },
  dog: { label: "The dog won over", hint: "Win the wild dog's trust", mood: 8, effect: "hopeful", effectDurTicks: 48, line: "Milestone: you are not alone on the island any more." },
  site: { label: "First place found", hint: "Find a place the island hides", mood: 6, effect: "inspired", effectDurTicks: 48, line: "Milestone: the island has secrets, and you have found the first of them." },
  signal: { label: "First signal lit", hint: "Light a signal fire on the rocks", mood: 8, effect: "hopeful", effectDurTicks: 72, line: "Milestone: your first signal smoke climbs over the island. Someone might see." },
  raftpart: { label: "First raft part made", hint: "Make a raft part at a workbench", mood: 6, effect: "inspired", effectDurTicks: 48, line: "Milestone: the first piece of a way off the island, made by your own hands." },
  raft: { label: "Raft assembled", hint: "Assemble a raft on the shore", mood: 8, effect: "hopeful", effectDurTicks: 72, line: "Milestone: she floats, or will. A way home waits on the shore." },
  day7: { label: "Survived a week", hint: "Survive to day 7", mood: 6, effect: "inspired", effectDurTicks: 24, line: "Milestone: a week on the island, and still standing. You mark it in the journal." },
  day30: { label: "Survived a month", hint: "Survive to day 30", mood: 8, effect: "inspired", effectDurTicks: 48, line: "Milestone: a month cast away. The island is becoming a place you know." },
  day100: { label: "Survived a hundred days", hint: "Survive to day 100", mood: 10, effect: "hopeful", effectDurTicks: 72, line: "Milestone: a hundred days. Whatever comes next, you have outlasted the island's worst." },
  winter: { label: "First winter day", hint: "See the first day of winter", mood: 4, effect: "inspired", effectDurTicks: 24, line: "Milestone: winter is here, and you are still here to meet it. Stores and firewood will tell." },
};
export const MILESTONE_ORDER: readonly string[] = Object.keys(MILESTONES);
export interface MilestoneState { kind: string; day: number }

export const hasMilestone = (
  list: readonly MilestoneState[] | undefined, kind: string,
): boolean => (list ?? []).some((m) => m.kind === kind);
export const milestoneList = (
  list: readonly MilestoneState[] | undefined,
): { kind: string; day: number; label: string }[] => (list ?? [])
  .filter((m) => MILESTONES[m.kind] && Number.isInteger(m.day))
  .map((m) => ({ kind: m.kind, day: m.day, label: (MILESTONES[m.kind] as MilestoneDef).label }))
  .sort((a, b) => a.day - b.day ||
    MILESTONE_ORDER.indexOf(a.kind) - MILESTONE_ORDER.indexOf(b.kind));
export const nextMilestones = (
  list: readonly MilestoneState[] | undefined, n = 3,
): { kind: string; label: string; hint: string }[] =>
  MILESTONE_ORDER.filter((k) => !hasMilestone(list, k)).slice(0, n)
    .map((k) => ({ kind: k, label: (MILESTONES[k] as MilestoneDef).label,
      hint: (MILESTONES[k] as MilestoneDef).hint }));

export interface Awarded extends MilestoneState {
  label: string; line: string; mood: number; effect: string; effectDurTicks: number;
}
// Mark one milestone if new (once only, ever).
export function awardMilestone(
  list: readonly MilestoneState[] | undefined, kind: string, day: number,
): { list: MilestoneState[]; awarded: Awarded | null } {
  const def = MILESTONES[kind];
  const current = [...(list ?? [])];
  if (!def || hasMilestone(current, kind)) return { list: current, awarded: null };
  const at = Number.isInteger(day) && day > 0 ? day : 1;
  return {
    list: [...current, { kind, day: at }],
    awarded: { kind, day: at, label: def.label, line: def.line, mood: def.mood,
      effect: def.effect, effectDurTicks: def.effectDurTicks },
  };
}
export function cleanMilestones(value: unknown, day: number): MilestoneState[] {
  const seen = new Map<string, number>();
  for (const m of Array.isArray(value) ? value : []) {
    if (!m || typeof m !== "object") continue;
    const { kind, day: d } = m as Record<string, unknown>;
    if (typeof kind !== "string" || !MILESTONES[kind]) continue;
    if (!Number.isInteger(d) || (d as number) < 1) continue;
    const at = Math.min(d as number, Math.max(1, day || 1));
    if (!seen.has(kind) || (seen.get(kind) as number) > at) seen.set(kind, at);
  }
  return [...seen].map(([kind, d]) => ({ kind, day: d }))
    .sort((a, b) => a.day - b.day ||
      MILESTONE_ORDER.indexOf(a.kind) - MILESTONE_ORDER.indexOf(b.kind));
}

// ---- Dreams: one a day at most, on waking from a sleep ----
export interface DreamDef {
  label: string; mood: number; effect?: string; effectChance?: number;
  effectDurTicks?: number; clear?: string; lines: readonly string[];
}
export const DREAMS: Readonly<Record<string, DreamDef>> = {
  quiet: { label: "a quiet dream of surf", mood: 1, lines: ["You dream of surf on an empty shore and wake unhurried.", "You dream of rain on leaves, far away, and wake calm."] },
  hopeful: { label: "a hopeful dream", mood: 6, effect: "inspired", effectChance: 0.5, lines: ["You dream of a sail growing on the horizon, and wake with your heart lifting.", "You dream of a harbour light and a voice calling your name, and wake determined.", "You dream of walking a street at home, unremarkable and wonderful, and wake smiling."] },
  nightmare: { label: "a nightmare", mood: -6, effect: "sore", effectDurTicks: 12, lines: ["You dream of eyes circling in the dark, always just behind you, and wake with your heart hammering.", "You dream the island is sinking under black water and wake clawing at the ground.", "You dream of something breathing outside the shelter, patient as the tide, and wake sore and unrested."] },
  fever: { label: "a fever dream", mood: -4, lines: ["Fever dreams: the trees lean in and whisper, and the surf says your name over and over.", "You dream in hot, broken pieces and wake wrung out, the illness still on you."] },
  hunger: { label: "a hungry dream", mood: -3, lines: ["You dream of a laden table just out of reach and wake with your stomach aching.", "You dream of bread, of soup, of anything cooked, and wake hungrier than you slept."] },
  dog: { label: "a dream of the dog", mood: 5, clear: "lonely", lines: ["You dream of {dog} running ahead of you down a beach that goes on forever, and wake glad of the company.", "You dream {dog} is asleep across your feet, heavy and warm, and wake less alone."] },
  season: { label: "a dream of the season", mood: 2, lines: ["You dream of the island in {season}, every leaf and stone in its place, and wake knowing the ground a little better.", "The {season} light follows you into sleep; you dream the island is a garden someone tends."] },
  discovery: { label: "a dream of the find", mood: 5, effect: "inspired", effectChance: 0.75, lines: ["You dream of the place you found, its corners full of things not yet seen, and wake eager to look again.", "The find turns over in your sleep and shows a new side; you wake with an idea half-formed."] },
  homesick: { label: "a homesick dream", mood: -4, lines: ["You dream of home so clearly you can smell it, and waking here is a small bereavement.", "You dream of faces at a table, laughing at something you cannot hear, and wake to the empty island."] },
  omen: { label: "a prophetic dream", mood: 2, effect: "inspired", effectChance: 0.4, lines: [] },
};

export interface DreamContext {
  mood: number; hunger: number; thirst: number; illness: number; injury: number;
  dog: string; dogName?: string; season: string;
  homesick?: boolean; lonely?: boolean; recentDiscovery?: boolean;
  signals?: number; predatorKnown?: boolean; intuition?: number;
}
// How likely each dream is, given the castaway's state (old
// dreamWeights): fever and hunger dominate, a tamed dog and a
// fresh find pull the other way, the omen dream is rare.
export function dreamWeights(ctx: DreamContext): Record<string, number> {
  const intuition = clamp(ctx.intuition ?? 3, 1, 5);
  return {
    quiet: 18,
    hopeful: 8 + ctx.mood / 6 + 4 * (ctx.signals ?? 0),
    nightmare: 7 + (ctx.mood < 40 ? 11 : ctx.mood < 55 ? 4 : 0) +
      (ctx.predatorKnown ? 6 : 0) + 4 * ctx.injury,
    fever: ctx.illness > 0 ? 26 * ctx.illness : 0,
    hunger: (ctx.hunger < 20 ? 38 : ctx.hunger < 35 ? 17 : 2) +
      (ctx.thirst < 20 ? 14 : ctx.thirst < 35 ? 6 : 0),
    dog: ctx.dog === "tamed" ? 17 : ctx.dog === "dead" ? 9 : 0,
    season: ctx.season === "winter" ? 13 : 8,
    discovery: ctx.recentDiscovery ? 24 : 0,
    homesick: ctx.homesick || ctx.lonely ? 19 : ctx.dog === "tamed" ? 1 : 5,
    omen: 5 + intuition,
  };
}
export function pickWeighted(weights: Record<string, number>, rng: () => number): string {
  const entries = Object.entries(weights).filter(([, w]) => w > 0);
  let roll = rng() * entries.reduce((n, [, w]) => n + w, 0);
  for (const [k, w] of entries) { roll -= w; if (roll < 0) return k; }
  return (entries[entries.length - 1] as [string, number])[0];
}
export interface PickedDream {
  kind: string; label: string; line: string; mood: number;
  effect: string | null; effectDurTicks: number | null; clear: string | null;
}
export function pickDream(ctx: DreamContext, rng: () => number): PickedDream {
  const kind = pickWeighted(dreamWeights(ctx), rng);
  const def = DREAMS[kind] as DreamDef;
  const mood = kind === "season" && ["autumn", "winter"].includes(ctx.season)
    ? -2 : def.mood;
  const grant = def.effect &&
    (def.effectChance === undefined || rng() < def.effectChance) ? def.effect : null;
  const raw = def.lines.length
    ? def.lines[Math.floor(rng() * def.lines.length) % def.lines.length] as string : "";
  const line = raw.replace("{dog}", ctx.dogName ?? "the dog")
    .replace("{season}", ctx.season || "spring");
  return { kind, label: def.label, line, mood, effect: grant,
    effectDurTicks: def.effectDurTicks ?? null, clear: def.clear ?? null };
}

// The prophetic dream's hint (old prophecy): reliability rides
// on intuition, about 45% at 1 to about 81% at 5, never certain;
// a wrong hint claims the opposite. Images, not facts.
export const prophecyAccuracy = (intuition?: number): number =>
  clamp(0.45 + 0.09 * (clamp(intuition ?? 3, 1, 5) - 1), 0.45, 0.81);
export interface ProphecyContext {
  intuition?: number; weatherName: string; foul: boolean;
  shipIn: number | null; predator: boolean; weatherNames: readonly string[];
}
export function prophecy(ctx: ProphecyContext, rng: () => number): {
  topic: string; claim: boolean | string; truthful: boolean; accuracy: number; text: string;
} {
  const accuracy = prophecyAccuracy(ctx.intuition);
  const truthful = rng() < accuracy;
  const topic = pickWeighted(
    { ship: ctx.shipIn ? 3 : 1, predator: ctx.predator ? 2.5 : 1, weather: ctx.foul ? 3 : 1.5 }, rng);
  if (topic === "ship") {
    const claim = truthful ? !!ctx.shipIn : !ctx.shipIn;
    return { topic, claim, truthful, accuracy, text: claim
      ? "You dream of a sail far out, white against the morning, growing as you watch. You wake looking at the horizon."
      : "You dream of an empty horizon, glassy and endless, and wake in no hurry to watch it." };
  }
  if (topic === "predator") {
    const claim = truthful ? ctx.predator : !ctx.predator;
    return { topic, claim, truthful, accuracy, text: claim
      ? "You dream of eyes circling just beyond the firelight, patient and hungry. You wake thinking of firewood."
      : "You dream the dark beyond the camp is empty and harmless, and wake easy about the night." };
  }
  const names = ctx.weatherNames.filter((n) => n !== ctx.weatherName);
  const claimed = truthful || !names.length ? ctx.weatherName
    : names[Math.floor(rng() * names.length) % names.length] as string;
  return { topic, claim: claimed, truthful, accuracy,
    text: `You dream of tomorrow's sky: ${claimed} over the island, so clear you can feel it on your skin. You wake half believing it.` };
}

// ---- Omens awake: rare signs, a few days apart at most ----
export interface OmenDef {
  label: string; mood: number; sky?: boolean; sign?: boolean;
  effect?: string; effectDurTicks?: number; lines: readonly string[];
}
export const OMENS: Readonly<Record<string, OmenDef>> = {
  birds: { label: "a flock of birds", mood: 2, sky: true, lines: ["A flock of birds crosses the island in a long ribbon, all heading the same way. You read the sky a little clearer for it.", "Birds burst from the trees and settle again in a pattern that means something. Tomorrow's sky feels easier to call."] },
  redSky: { label: "a red sky", mood: 3, sky: true, lines: ["The sky burns red at the edge of the day. Sailors' warning or promise, you watch it a long while."] },
  tracks: { label: "strange tracks", mood: -2, sign: true, lines: ["Strange tracks cross your path, too large for anything you hunt. Whatever made them, a fire would keep it away.", "You find tracks circling where you walk, fresh since the dew. Something hunts here; fire is the answer."] },
  sail: { label: "a sail on the horizon", mood: 4, effect: "hopeful", effectDurTicks: 24, lines: ["Far out, a sail shows white against the water. Real or not, your heart is up and watching."] },
};
export interface OmenContext {
  hour: number; weather: string; code: string | null; nearWater: boolean;
  signKnown: boolean; shipSoon: boolean; tomorrowFoul: boolean;
}
export function omenKinds(ctx: OmenContext): string[] {
  const out: string[] = [];
  if (ctx.hour <= 13 && !["storm", "thunder", "fog", "rain", "drizzle"].includes(ctx.weather)) out.push("birds");
  if ((ctx.hour <= 1 || (ctx.hour >= 13 && ctx.hour <= 15)) &&
    !["fog", "rain", "storm", "thunder"].includes(ctx.weather)) out.push("redSky");
  if (ctx.hour <= 15 && ctx.code && ["F", "G", "M", "H"].includes(ctx.code)) out.push("tracks");
  if (ctx.hour <= 15 && ctx.nearWater && !["fog", "storm", "thunder"].includes(ctx.weather)) out.push("sail");
  return out;
}
export interface PickedOmen {
  kind: string; label: string; mood: number; sky: boolean; sign: boolean;
  effect: string | null; effectDurTicks: number | null; line: string;
}
export function pickOmen(ctx: OmenContext, rng: () => number): PickedOmen | null {
  const kinds = omenKinds(ctx);
  if (!kinds.length) return null;
  const weights: Record<string, number> = { birds: 3, redSky: 2, tracks: 2, sail: 2 };
  const kind = pickWeighted(
    Object.fromEntries(kinds.map((k) => [k, weights[k] as number])), rng);
  const def = OMENS[kind] as OmenDef;
  const line = def.lines[Math.floor(rng() * def.lines.length) % def.lines.length] as string;
  const base = { kind, label: def.label, mood: def.mood, sky: !!def.sky,
    sign: !!def.sign, effect: def.effect ?? null,
    effectDurTicks: def.effectDurTicks ?? null, line };
  if (kind === "sail" && !ctx.shipSoon) {
    return { ...base, mood: -3, sky: false, effect: null, effectDurTicks: null,
      line: "Far out, something white shows on the water — a sail? You watch until your eyes ache, and it is only light on the waves." };
  }
  if (kind === "redSky" && ctx.tomorrowFoul) {
    return { ...base, mood: -2,
      line: "The sky burns red at the edge of the day, and the air feels heavy with coming weather. You read it as a warning." };
  }
  if (kind === "tracks" && ctx.signKnown) {
    return { ...base, sign: false,
      line: "Fresh tracks cross your path again, circling wide. It is still out there; a fire tonight, for certain." };
  }
  return base;
}

// Saved dream/omen state (old s.omens): last of each (the
// once-a-day dream gate, the omen cooldown) and skyUntilStep,
// when a sky omen's forecast edge runs out.
export interface OmensState {
  dreamDay: number; dreamKind: string | null;
  omenDay: number; omenKind: string | null; skyUntilStep: number;
}
export const emptyOmens = (): OmensState => ({
  dreamDay: 0, dreamKind: null, omenDay: 0, omenKind: null, skyUntilStep: 0,
});
export function cleanOmens(value: unknown, step: number, day: number): OmensState {
  const o = (value && typeof value === "object" ? value : {}) as Record<string, unknown>;
  const d = Math.max(1, day || 1);
  const dayField = (v: unknown): number =>
    Number.isInteger(v) && (v as number) > 0 ? Math.min(v as number, d) : 0;
  return {
    dreamDay: dayField(o.dreamDay),
    dreamKind: typeof o.dreamKind === "string" && DREAMS[o.dreamKind] ? o.dreamKind : null,
    omenDay: dayField(o.omenDay),
    omenKind: typeof o.omenKind === "string" && OMENS[o.omenKind] ? o.omenKind : null,
    skyUntilStep: Number.isInteger(o.skyUntilStep) && (o.skyUntilStep as number) > step
      ? Math.min(o.skyUntilStep as number, step + 48 * 750) : 0,
  };
}
