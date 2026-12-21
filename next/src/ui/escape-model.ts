// Escape/end-screen models (S6-T1 part B): pure reads of sim
// state for the HUD — the ship reading, the barge
// and its odds, milestones, and the ending
// (hero mood moved to mood-model.ts, the creation sheet to
// character-model.ts). The HUD only renders
// these and sends commands back.

import { MILESTONE_ORDER, nextMilestones } from "../rules/dreams.ts";
import {
  endingText,
} from "../rules/escape.ts";
import { bargeOdds } from "../sim/barge.ts";
import { raftEntity } from "../sim/escape.ts";
import { atForge } from "../sim/trip.ts";
import type { SimState } from "../sim/state.ts";

export interface EscapeModel {
  raft: { hull: number; size: number } | null;
  // Set while the host stands at the barge.
  launch: { odds: number; supplies: number; home: boolean } | null;
  milestonesDone: number;
  milestonesTotal: number;
  nextMilestone: string | null;
}

export function escapeModel(state: SimState): EscapeModel {
  const raft = raftEntity(state);
  const hero = state.actors[0];
  const near = !!raft && !!hero && !hero.dead &&
    Math.abs(hero.x - raft.x) + Math.abs(hero.y - raft.y) <= 2.2;
  const next = nextMilestones(state.escape.milestones);
  return {
    raft: raft ? { hull: raft.hull, size: raft.size } : null,
    launch: near ? { ...bargeOdds(state), home: atForge(state) } : null,
    milestonesDone: state.escape.milestones.length,
    milestonesTotal: MILESTONE_ORDER.length,
    nextMilestone: next[0]?.hint ?? null,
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
