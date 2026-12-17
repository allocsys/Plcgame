// Escape/mood/end-screen models (S6-T1 part B): pure reads of
// sim state for the HUD — signals seen, the ship reading, raft
// and boat boarding choices with odds, hero mood and named
// effects, milestones, and the ending. The HUD only renders
// these and sends commands back.

import { defaultSheet, sheetPointsLeft, sheetProblem } from "../rules/character.ts";
import type { CharacterSheet } from "../rules/character.ts";
import { MILESTONE_ORDER, nextMilestones } from "../rules/dreams.ts";
import {
  ESCAPE_SIGNALS, endingText, raftCapacity, shipHint,
} from "../rules/escape.ts";
import { activeEffects, effectDef, moodBandFx } from "../rules/mood.ts";
import { dayAtStep } from "../rules/time-scale.ts";
import { weatherCodeAtStep } from "../rules/weather.ts";
import { buildingNear } from "../sim/camp.ts";
import { raftCandidates, raftEntity, rescueCandidates } from "../sim/escape.ts";
import type { BoardCandidate } from "../sim/escape.ts";
import { raftLoad } from "../sim/voyage.ts";
import { raftLostOdds, raftOdds } from "../rules/escape.ts";
import type { ActorState, SimState } from "../sim/state.ts";
import { heroOf, livingParty } from "../sim/state.ts";

export interface EscapeModel {
  signals: number;
  signalsNeeded: number;
  shipText: string;
  shipToday: boolean;
  raft: { hull: number; size: number; capacity: number } | null;
  boat: { room: number; ticksLeft: number; candidates: BoardCandidate[] } | null;
  launch: {
    capacity: number; candidates: BoardCandidate[];
    odds: number; lostOdds: number; supplies: number;
  } | null;
  milestonesDone: number;
  milestonesTotal: number;
  nextMilestone: string | null;
}

export function escapeModel(state: SimState): EscapeModel {
  const hero = heroOf(state);
  const day = dayAtStep(state.step);
  const lookout = hero
    ? buildingNear(state, "lookout", hero.x, hero.y, 1.6) !== null : false;
  const hint = shipHint({
    seed: state.seed, day,
    intuition: hero?.stats.intuition ?? 3, lookout,
  });
  const raft = raftEntity(state);
  const boat = state.escape.rescue;
  const candidates = raftCandidates(state);
  const here = livingParty(state).filter((a) =>
    candidates.find((c) => c.id === a.id)?.here);
  const load = raftLoad(here.slice(0, raft ? raftCapacity(raft.size) : 0), 4);
  const weather = weatherCodeAtStep(state.seed, state.step);
  const next = nextMilestones(state.escape.milestones);
  return {
    signals: state.escape.signalDays.length,
    signalsNeeded: ESCAPE_SIGNALS,
    shipText: hint.text,
    shipToday: hint.today,
    raft: raft ? { hull: raft.hull, size: raft.size, capacity: raftCapacity(raft.size) } : null,
    boat: boat ? {
      room: boat.room,
      ticksLeft: Math.max(0, Math.ceil((boat.untilStep - state.step) / 750)),
      candidates: rescueCandidates(state),
    } : null,
    launch: raft ? {
      capacity: raftCapacity(raft.size),
      candidates,
      odds: raftOdds({ weather, hull: raft.hull, size: raft.size,
        supplies: load.score, boarded: Math.max(1, Math.min(here.length, raftCapacity(raft.size))) }),
      lostOdds: raftLostOdds(weather, load.score),
      supplies: load.score,
    } : null,
    milestonesDone: state.escape.milestones.length,
    milestonesTotal: MILESTONE_ORDER.length,
    nextMilestone: next[0]?.hint ?? null,
  };
}

export interface MoodModel {
  value: number;
  band: string;
  effects: { kind: string; label: string; good: boolean; why: string; ticksLeft: number }[];
  lastRest: number | null;
}

export function moodModel(state: SimState, actor: ActorState): MoodModel {
  return {
    value: Math.round(actor.mood),
    band: moodBandFx(actor.mood).kind,
    effects: activeEffects(actor.effects, state.step).map((e) => {
      const def = effectDef(e.kind);
      return {
        kind: e.kind, label: def?.label ?? e.kind, good: def?.good ?? true,
        why: def?.why ?? "",
        ticksLeft: Math.max(0, Math.ceil((e.untilStep - state.step) / 750)),
      };
    }),
    lastRest: actor.lastRest,
  };
}

export interface EndModel {
  title: string;
  lines: string[];
  day: number;
  via: string;
}

export function endModel(state: SimState): EndModel | null {
  const ending = state.escape.ending;
  if (!state.escape.over || !ending) return null;
  const text = endingText(ending);
  return { title: text.title, lines: text.lines, day: ending.day, via: ending.via };
}

// Character creation sheet model: points and problem live.
export interface SheetModel {
  sheet: CharacterSheet;
  pointsLeft: number;
  problem: string | null;
}
export function sheetModel(sheet: CharacterSheet = defaultSheet()): SheetModel {
  return { sheet, pointsLeft: sheetPointsLeft(sheet), problem: sheetProblem(sheet) };
}
