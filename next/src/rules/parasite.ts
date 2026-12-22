// The parasite itself (plan.md section 8a): the voice has a life apart
// from any one host. Strain, suspicion and residue belong to the host;
// level, xp, taint and the host count belong to us and live on
// state.parasite. Pure constants and pure formulas; sim/parasite.ts
// owns mutation. P7b-1 adds the state and xp only: nothing reads the
// level yet (perks are P7b-2, host death is P7b-3).
import { clamp } from "./bonds.ts";
import { cleanAsk, cleanDebt, cleanSour } from "./debt.ts";
import type { MindPath } from "./discovery.ts";
import { cleanBranches, effectsOf, startBranches } from "./branches.ts";
import type { BranchState } from "./branches.ts";
import { cleanEchoBank, startEchoBank } from "./echo-bank.ts";
import type { EchoBank } from "./echo-bank.ts";
import { cleanEra, startEra } from "./era.ts";
import type { EraState } from "./era.ts";
import { cleanDogThread, startDogThread } from "./dog-host.ts";
import { cleanDormant } from "./dormant.ts";
import type { Dormant } from "./dormant.ts";
import type { DogThread } from "./dog-host.ts";
import { cleanFocus, focusCap } from "./focus.ts";
import { CLASH_FIT } from "./mind.ts";
import { cleanPurger, startPurger } from "./purger.ts";
import { DEFAULT_DIFFICULTY, cleanDifficulty } from "./difficulty.ts";
import type { Difficulty } from "./difficulty.ts";
import type { PurgerState } from "./purger.ts";
import { cleanRival, startRival } from "./rival.ts";
import type { RivalState } from "./rival.ts";
import { cleanLore, startLore } from "./lore.ts";
import type { Lore } from "./lore.ts";
import { cleanCrossroads, startCrossroads } from "./crossroads.ts";
import type { Crossroads } from "./crossroads.ts";
import { cleanThoughtLog } from "./thought-log.ts";
import type { ThoughtEntry } from "./thought-log.ts";
import { cleanToneAt, toneOf } from "./tone.ts";
import type { VoiceTone } from "./tone.ts";

export const LEVEL_CAP = 10;

// Total xp needed to stand at level n (index n - 1). Small steps, no
// single spike; all of it tunable here.
export const XP_AT: readonly number[] = [0, 30, 100, 200, 320, 470, 650, 860, 1100, 1380];
export const XP_CAP: number = XP_AT[LEVEL_CAP - 1] ?? 0;

// Xp sources (plan.md 8a). A landed nudge earns up to XP_NUDGE_MAX,
// scaled by how well it fit him. Revelations pay more, a day survived
// with a host who is alive and well pays a steady amount.
export const XP_NUDGE_MAX = 2;
export const XP_HUNCH = 6;
export const XP_INSIGHT = 10;
export const XP_GIFT = 15;
export const XP_DAY = 8;
export const WELL_HP_SHARE = 0.5; // "well" means at least this share of his health

// Xp for a Discovery outcome he settles into. Ally most, Partner and
// Cowed less, Forget and Hostile none.
export const PATH_XP: Readonly<Record<MindPath, number>> = {
  none: 0, partner: 10, cowed: 10, ally: 20, hostile: 0,
};

// What the voice carries from host to host (plan.md 8a, "Taint").
export interface Taint {
  corruption: number; // from Partner, 0..100
  resentment: number; // from Cowed, 0..100
}

export interface ParasiteState {
  level: number; // 1..LEVEL_CAP, always the level its xp has reached
  xp: number; // 0..XP_CAP
  taint: Taint;
  hosts: number; // hosts carried this run, the first one counts
  adrift: { sinceStep: number; dormant?: Dormant } | null; // set while it has no host (P7b-3); dormant once it waits in the ground (RESCUE-3)
  memory: string[]; // ideas given before, oldest first (see MEMORY_MAX)
  focus: number; // 0..focusCap(level), spent by omens and the like (P7d-1)
  tone: VoiceTone | null; // null until chosen (P7d-2)
  toneAt: number; // the level it was chosen at
  lastSign: number | null; // step of the last sign, null if none (P7d-3)
  lastDream: number | null; // step of the last whispered dream (P7e-1)
  dreams: number; // whispered dreams lately; fades by a day (P7e-1)
  overshadow: { actor: number; until: number } | null; // who the voice holds, and until when (P7e-2)
  lastOvershadow: number | null; // step it last took someone, null if never
  fedDay: number; // the game day the feeding count belongs to (P7e-3)
  fedCount: number; // feedings that day, for diminishing returns
  debt: number; // 0..100, what he owes the voice for favors (P7e-3b)
  sour: number; // collections lately; fades by a day, turns him Hostile
  ask: number | null; // step he asked the voice for an answer, null if not asking
  askDay: number; // the game day he last asked (one ask a day), -1 if never
  dog: DogThread; // the dog as a scout carrier, and the lifeboat when the host falls (P7f-3)
  branches: BranchState; // paths picked at levels 3, 6 and 9 (P7f-4)
  rival: RivalState; // another voice in the camp; off unless the player allows it (P7g-1)
  purger: PurgerState; // a companion who hunts the carriers (P7g-2)
  guided: boolean; // a fresh game the app began: day-one pacing and the tutorial nudge (P8-1)
  taught: boolean; // the first thought has landed, so the lesson is over (P8-1)
  difficulty: Difficulty; // how fast the host grows wary; normal unless the player sets it (P8-2)
  echo: EchoBank; // what the voice itself learned from its hosts, per domain (ECHOES-1)
  log: ThoughtEntry[]; // the last thoughts sent and what became of them, oldest first (PUI-3)
  lore: Lore; // sightings per thing the host has handled; what the voice knows (CRAFT-UNKNOWN-2)
  era: EraState; // the era, its host generations and label year (ERA-1)
  crossroads: Crossroads; // the moment he leans to the worse choice (FEEL-CHOICE)
}

export function startParasite(): ParasiteState {
  return { level: 1, xp: 0, taint: { corruption: 0, resentment: 0 }, hosts: 1, adrift: null, memory: [], focus: focusCap(1), tone: null, toneAt: 1, lastSign: null, lastDream: null, dreams: 0, overshadow: null, lastOvershadow: null, fedDay: 0, fedCount: 0, debt: 0, sour: 0, ask: null, askDay: -1, dog: startDogThread(), branches: startBranches(), rival: startRival(), purger: startPurger(), guided: false, taught: false, difficulty: DEFAULT_DIFFICULTY, echo: startEchoBank(), log: [], lore: startLore(), era: startEra(), crossroads: startCrossroads() };
}

// What each level gives (plan.md 8a). Small steps: every multiplier is
// exactly 1 at level 1, so a fresh voice plays as it did before perks.
export const TOLL_STEP = 0.05; // gentler toll: strain per nudge, per level above 1
export const QUIET_STEP = 0.04; // quieter: suspicion gained, per level above 1
export const REACH_STEP = 0.05; // reach: price of a thought against his nature
export const MEMORY_BASE = 0.75; // an idea given before, at level 1
export const MEMORY_STEP = 0.025; // ... and cheaper again per level above 1
export const MEMORY_MAX = 40; // ideas remembered; the oldest are forgotten
export const COST_FLOOR = 0.25; // no mix of perks makes a nudge cheaper than this
export const LEAP_RANGE_BASE = 6; // tiles a leap can reach at level 1 (used from P7b-3)
export const LEAP_BONUS_STEP = 0.02; // leap odds per level above 1 (used from P7b-3)

export interface Perks {
  toll: number; // x strain
  quiet: number; // x suspicion gained
  reach: number; // x strain when the thought clashes with his nature
  memory: number; // x strain when we gave this idea before
  leapRange: number; // tiles
  leapBonus: number; // added to the leap roll
}

export function perksAt(level: number): Perks {
  const up = clamp(Math.floor(level), 1, LEAP_CAP_LEVEL) - 1;
  return {
    toll: 1 - TOLL_STEP * up,
    quiet: 1 - QUIET_STEP * up,
    reach: 1 - REACH_STEP * up,
    memory: MEMORY_BASE - MEMORY_STEP * up,
    leapRange: LEAP_RANGE_BASE + up,
    leapBonus: LEAP_BONUS_STEP * up,
  };
}
const LEAP_CAP_LEVEL = LEVEL_CAP;

// Key for an idea worth remembering, or null for the ones that are
// not ideas (go, do, sleep, suggest).
export function memoryKey(kind: string, detail: string | null | undefined): string | null {
  return detail ? `${kind}:${detail}` : null;
}

export function remembers(parasite: ParasiteState, key: string | null): boolean {
  return key !== null && parasite.memory.includes(key);
}

export function remember(parasite: ParasiteState, key: string | null): void {
  if (key === null || parasite.memory.includes(key)) return;
  parasite.memory.push(key);
  if (parasite.memory.length > MEMORY_MAX) parasite.memory.splice(0, parasite.memory.length - MEMORY_MAX);
}

// The factor on a nudge's strain: toll, cheaper against his nature
// (reach), cheaper when given before (memory), never under the floor.
export function nudgeCostFactor(parasite: ParasiteState, fit: number, key: string | null): number {
  const perks = perksAt(parasite.level);
  let factor = perks.toll * effectsOf(parasite.branches, parasite.level).toll;
  if (fit < CLASH_FIT) factor *= perks.reach;
  if (remembers(parasite, key)) factor *= perks.memory;
  return Math.max(COST_FLOOR, factor);
}

// The level a pile of xp has reached.
export function levelAt(xp: number): number {
  let level = 1;
  for (let n = 2; n <= LEVEL_CAP; n++) {
    if (xp >= (XP_AT[n - 1] ?? Infinity)) level = n;
  }
  return level;
}

// Xp still needed for the next level, 0 at the cap.
export function xpToNext(xp: number): number {
  const level = levelAt(xp);
  return level >= LEVEL_CAP ? 0 : (XP_AT[level] ?? 0) - xp;
}

// Xp for a nudge he took as his own. Fit is 0..1.
export function nudgeXp(fit: number): number {
  return XP_NUDGE_MAX * clamp(fit, 0, 1);
}

// Adds xp (never negative here) and keeps level in step. Returns how
// many levels it gained.
export function addXp(parasite: ParasiteState, amount: number): number {
  if (!(amount > 0)) return 0;
  const before = parasite.level;
  parasite.xp = clamp(parasite.xp + amount, 0, XP_CAP);
  parasite.level = levelAt(parasite.xp);
  return parasite.level - before;
}

function num(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

// Who the voice holds right now, or null; junk drops.
function cleanHold(value: unknown): { actor: number; until: number } | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  const raw = value as Record<string, unknown>;
  const actor = num(raw.actor, -1);
  const until = num(raw.until, -1);
  return actor >= 0 && until >= 0 ? { actor: Math.floor(actor), until } : null;
}

// Save backfill: older saves load at level 1, no taint, not adrift.
// Junk drops, and the level is rebuilt from the xp so the two never
// disagree.
export function cleanParasite(value: unknown): ParasiteState {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return startParasite();
  const raw = value as Record<string, unknown>;
  const xp = clamp(num(raw.xp, 0), 0, XP_CAP);
  const taint = typeof raw.taint === "object" && raw.taint !== null && !Array.isArray(raw.taint)
    ? raw.taint as Record<string, unknown> : {};
  const adrift = typeof raw.adrift === "object" && raw.adrift !== null && !Array.isArray(raw.adrift)
    ? raw.adrift as Record<string, unknown> : null;
  const since = adrift ? num(adrift.sinceStep, -1) : -1;
  const dormant = adrift ? cleanDormant(adrift.dormant) : null;
  const level = levelAt(xp);
  return {
    level,
    focus: cleanFocus(raw.focus, level),
    tone: toneOf(raw.tone),
    toneAt: cleanToneAt(raw.toneAt, level),
    lastSign: typeof raw.lastSign === "number" && Number.isFinite(raw.lastSign) ? raw.lastSign : null,
    lastDream: typeof raw.lastDream === "number" && Number.isFinite(raw.lastDream) ? raw.lastDream : null,
    dreams: Math.max(0, Math.min(99, Math.floor(num(raw.dreams, 0)))),
    overshadow: cleanHold(raw.overshadow),
    lastOvershadow: typeof raw.lastOvershadow === "number" && Number.isFinite(raw.lastOvershadow) ? raw.lastOvershadow : null,
    fedDay: Math.max(0, Math.floor(num(raw.fedDay, 0))),
    fedCount: Math.max(0, Math.min(99, Math.floor(num(raw.fedCount, 0)))),
    debt: cleanDebt(raw.debt),
    sour: cleanSour(raw.sour),
    ask: cleanAsk(raw.ask),
    askDay: Math.max(-1, Math.floor(num(raw.askDay, -1))),
    dog: cleanDogThread(raw.dog, since >= 0),
    branches: cleanBranches(raw.branches),
    rival: cleanRival(raw.rival),
    purger: cleanPurger(raw.purger),
    guided: raw.guided === true,
    taught: raw.taught === true,
    difficulty: cleanDifficulty(raw.difficulty),
    echo: cleanEchoBank(raw.echo),
    log: cleanThoughtLog(raw.log),
    lore: cleanLore(raw.lore),
    era: cleanEra(raw.era),
    crossroads: cleanCrossroads(raw.crossroads),
    xp,
    taint: {
      corruption: clamp(num(taint.corruption, 0), 0, 100),
      resentment: clamp(num(taint.resentment, 0), 0, 100),
    },
    hosts: Math.max(1, Math.floor(num(raw.hosts, 1))),
    adrift: since >= 0 ? { sinceStep: since, ...(dormant ? { dormant } : {}) } : null,
    memory: Array.isArray(raw.memory)
      ? [...new Set(raw.memory.filter((k): k is string => typeof k === "string" && k.length > 0 && k.length < 64))]
        .slice(-MEMORY_MAX)
      : [],
  };
}
