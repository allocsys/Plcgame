// The Rival voice (plan.md 8c, P7g-1). Another castaway carries a
// different parasite. It is OFF by default: the player turns it on
// with a setting (command `rival`, action "on"). Once on, it arrives
// on day RIVAL_DAY in a companion and stays hidden until a nudge
// clashes with it ("someone else is whispering"). Contested nudges go
// to whichever fits the host better. The player's four answers:
// cooperate (share focus), outcompete (win host by host), expel (a
// contest roll on level and focus) and absorb (take its strength for
// xp and taint). A leaf: numbers and pure formulas; sim/rival.ts
// mutates. No RNG here.
import { clamp } from "./bonds.ts";
import { rollBetween } from "./era.ts";
import { ticksToSteps } from "./time-scale.ts";

export const RIVAL_DAY = 4; // the first day it may arrive
export const RIVAL_LEVEL_MAX = 10; // as the voice's own level cap
export const RIVAL_START_LEVEL = 2; // the weakest it arrives
export const RIVAL_HOLD = 3; // its grip on a host; won contests loosen it
export const RIVAL_WHISPER_HOURS = 4; // it whispers to its host this often
export const RIVAL_WINDOW_STEPS = ticksToSteps(2); // a whisper still counts for two game hours
export const RIVAL_FIT_BASE = 0.45; // how well its thought fits, at level 1
export const RIVAL_FIT_STEP = 0.04; // ... and per level above 1
export const OUTCOMPETE_EDGE = 0.1; // outcompeting adds this to the fit of our thought
export const COOPERATE_FOCUS = 1; // focus a cooperating rival shares each game hour
export const LOST_STRAIN = 2; // strain a lost contest costs the host
export const EXPEL_FOCUS = 20;
export const ABSORB_FOCUS = 25;
export const FAIL_SUSPICION = 8; // a failed expel or absorb makes the host wonder
export const ABSORB_XP_BASE = 20;
export const ABSORB_XP_STEP = 12; // per rival level
export const ABSORB_CORRUPTION = 15; // taint a swallowed voice leaves
export const DRIVEN_MAX = 8; // hosts it remembers having been driven from

export const RIVAL_STANCES = ["none", "cooperate", "outcompete"] as const;
export type RivalStance = (typeof RIVAL_STANCES)[number];

export const RIVAL_ACTIONS = ["on", "off", "cooperate", "outcompete", "expel", "absorb", "ask", "rite", "feed"] as const;
export type RivalAction = (typeof RIVAL_ACTIONS)[number];
export const isRivalAction = (value: unknown): value is RivalAction =>
  typeof value === "string" && (RIVAL_ACTIONS as readonly string[]).includes(value);

// ERA-R (plan.md 17): the world brings one rival daimon in the first era,
// once two hosts have been lost, unless the player has sent the idea away.
// Each has an agenda: it fights the thoughts that cross it harder, or (the
// leech) feeds on the voice itself.
export const RIVAL_AGENDAS = ["hoarder", "shepherd", "zealot", "leech"] as const;
export type RivalAgenda = (typeof RIVAL_AGENDAS)[number];
export const RIVAL_ERA = 0;
export const RIVAL_GENERATION = 2;
export const AGENDA_EDGE = 0.15; // added to its fit against a thought it fights
export const LEECH_DRAIN = 1; // focus a leech takes from the voice each game hour
export const AGENDA_FIGHTS: Readonly<Record<RivalAgenda, readonly string[]>> = {
  hoarder: ["use", "make"], shepherd: ["go", "invite"], zealot: ["hunch", "insight", "gift"], leech: [],
};
export const AGENDA_LINES: Readonly<Record<RivalAgenda, string>> = {
  hoarder: "It hoards: it fights any thought that spends or makes.",
  shepherd: "It keeps the flock close: it fights any thought that sends him off or brings someone in.",
  zealot: "It is a zealot: it fights new ideas, gifts and insights.",
  leech: "It is a leech: it feeds on the voice's focus every hour.",
};
export const isRivalAgenda = (value: unknown): value is RivalAgenda =>
  typeof value === "string" && (RIVAL_AGENDAS as readonly string[]).includes(value);
export function rollAgenda(seed: number, generation: number): RivalAgenda {
  return RIVAL_AGENDAS[rollBetween(seed, 9000 + generation, 0, RIVAL_AGENDAS.length - 1)] as RivalAgenda;
}
export const agendaEdge = (agenda: RivalAgenda | null, kind: string | undefined): number =>
  agenda !== null && kind !== undefined && AGENDA_FIGHTS[agenda].includes(kind) ? AGENDA_EDGE : 0;
// Whether the world brings the rival now: first era, two hosts lost, not
// sent away, not already here or gone.
export function worldStartsRival(era: { index: number; generation: number }, rival: RivalState): boolean {
  return !rival.on && !rival.gone && !rival.declined && rival.agenda === null &&
    era.index === RIVAL_ERA && era.generation >= RIVAL_GENERATION;
}

export interface RivalState {
  on: boolean; // the setting; off by default
  host: number | null; // actor id it speaks through, null before it arrives and after it is gone
  gone: boolean; // it left for good; it never comes back
  known: boolean; // the player has noticed another whisperer
  level: number; // 1..RIVAL_LEVEL_MAX
  hold: number; // 0..RIVAL_HOLD, its grip on this host
  stance: RivalStance;
  lastWhisper: number | null; // step it last whispered to its host
  driven: number[]; // hosts it was forced out of
  agenda: RivalAgenda | null; // what it wants, set when the world starts it (ERA-R)
  declined: boolean; // the player sent it away: the world does not start it again
  // New play (sim/second-voice.ts).
  clues?: number;
  asked?: boolean;
  clueDay?: number;
  uneaseDay?: number;
  deedDay?: number;
}

export function startRival(): RivalState {
  return { on: false, host: null, gone: false, known: false, level: RIVAL_START_LEVEL, hold: RIVAL_HOLD, stance: "none", lastWhisper: null, driven: [], agenda: null, declined: false };
}

const num = (value: unknown, fallback: number): number =>
  typeof value === "number" && Number.isFinite(value) ? value : fallback;

// Save backfill: old saves have no rival (off). Junk drops.
export function cleanRival(value: unknown): RivalState {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return startRival();
  const raw = value as Record<string, unknown>;
  const host = num(raw.host, -1);
  const gone = raw.gone === true;
  const on = raw.on === true;
  return {
    on,
    host: !gone && on && host >= 0 ? Math.floor(host) : null,
    gone: on && gone,
    known: on && raw.known === true,
    level: clamp(Math.floor(num(raw.level, RIVAL_START_LEVEL)), 1, RIVAL_LEVEL_MAX),
    hold: clamp(Math.floor(num(raw.hold, RIVAL_HOLD)), 0, RIVAL_HOLD),
    stance: (RIVAL_STANCES as readonly string[]).includes(raw.stance as string) ? raw.stance as RivalStance : "none",
    lastWhisper: typeof raw.lastWhisper === "number" && Number.isFinite(raw.lastWhisper) ? raw.lastWhisper : null,
    driven: Array.isArray(raw.driven)
      ? raw.driven.filter((id): id is number => typeof id === "number" && Number.isInteger(id) && id >= 0).slice(-DRIVEN_MAX)
      : [],
    agenda: on && isRivalAgenda(raw.agenda) ? raw.agenda : null,
    declined: raw.declined === true,
    ...(typeof raw.clues === "number" ? { clues: raw.clues } : {}),
    ...(raw.asked === true ? { asked: true } : {}),
    ...(typeof raw.clueDay === "number" ? { clueDay: raw.clueDay } : {}),
    ...(typeof raw.uneaseDay === "number" ? { uneaseDay: raw.uneaseDay } : {}),
    ...(typeof raw.deedDay === "number" ? { deedDay: raw.deedDay } : {}),
  };
}

// The level it arrives at: a step behind the voice, never under the start level.
export const arrivalLevel = (voiceLevel: number): number =>
  clamp(Math.floor(num(voiceLevel, 1)) - 1, RIVAL_START_LEVEL, RIVAL_LEVEL_MAX);

// How well its thought fits the host: a stronger rival fits better.
export const rivalFit = (level: number): number =>
  clamp(RIVAL_FIT_BASE + RIVAL_FIT_STEP * (Math.floor(num(level, 1)) - 1), 0.3, 0.95);

export type Verdict = "ours" | "rival";

// A contested nudge goes to whichever fits the host better. A tie goes
// to us. Cooperating always lets ours through; outcompeting gives ours
// an edge.
export function contest(ourFit: number, rivalLevel: number, stance: RivalStance, agendaBonus = 0): Verdict {
  if (stance === "cooperate") return "ours";
  const ours = num(ourFit, 0) + (stance === "outcompete" ? OUTCOMPETE_EDGE : 0);
  return ours >= rivalFit(rivalLevel) + agendaBonus ? "ours" : "rival";
}

// The rival's own focus, a half of what a voice of its level holds.
export const rivalFocus = (level: number): number => 20 + 3 * (Math.floor(num(level, 1)) - 1);

// Chance to push it out: level and focus decide. Clamped 0.1..0.9.
export function expelChance(ourLevel: number, ourFocus: number, rivalLevel: number): number {
  const gap = num(ourLevel, 1) - num(rivalLevel, 1);
  return clamp(0.5 + 0.08 * gap + (num(ourFocus, 0) - rivalFocus(rivalLevel)) / 200, 0.1, 0.9);
}

// We can swallow it only when we are at least as strong.
export const canAbsorb = (ourLevel: number, rivalLevel: number): boolean => num(ourLevel, 1) >= num(rivalLevel, 1);

export function absorbChance(ourLevel: number, rivalLevel: number): number {
  return clamp(0.4 + 0.1 * (num(ourLevel, 1) - num(rivalLevel, 1)), 0.15, 0.9);
}

export const absorbXp = (rivalLevel: number): number =>
  ABSORB_XP_BASE + ABSORB_XP_STEP * Math.floor(num(rivalLevel, 1));
