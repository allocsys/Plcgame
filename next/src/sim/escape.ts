// Raft and endings in the sim (S6-T1 part B), ported
// from engine/actors/voyage.js + rescue.js and acts-rescue.js
// (the rescue boat is gone, RESCUE-2a):
// departure is a party choice (who boards, who stays, supplies
// aboard, each companion's consent), the voyage is seeded (one
// roll, then a lost-at-sea roll per boarded actor), and the
// ending names who boarded, stayed and died. Numbers in
// rules/escape.ts.

import { refusesToLeave } from "../rules/bonds.ts";
import type { EndingState, EndingVia } from "../rules/escape.ts";
import {
  ESCAPE_SIGNALS, RAFT_GATHER, SAIL_NOTE, shipDay,
} from "../rules/escape.ts";
import { STEPS_PER_DAY, dayAtStep } from "../rules/time-scale.ts";
import type { SimEvent } from "./events.ts";
import { applyRelEvent, recordConduct } from "./relations.ts";
import type { ActorState, EntityState, SimState } from "./state.ts";
import { heroOf, livingParty } from "./state.ts";

const note = (events: SimEvent[], actor: ActorState | null, text: string): void => {
  events.push({ type: "note", actor: actor?.id ?? null, text });
};
export const names = (list: ActorState[]): string => list.map((a) => a.name).join(" and ");
export const raftEntity = (state: SimState): EntityState | null =>
  state.entities.find((e) => e.kind === "raft") ?? null;
const distTo = (a: ActorState, x: number, y: number): number =>
  Math.abs(a.x - x) + Math.abs(a.y - y);

// ---- Endings ----
export function endingFacts(state: SimState, via: EndingVia, cause: string,
  dog: boolean): EndingState {
  return {
    via, day: dayAtStep(state.step), cause, dog,
    voice: { level: state.parasite.level, hosts: state.parasite.hosts },
    boarded: state.actors.filter((a) => a.fate === "rescued").map((a) => a.name),
    left: state.actors.filter((a) => !a.dead && !a.fate).map((a) => a.name),
    deserted: state.actors.filter((a) => !a.dead && a.fate === "deserted")
      .map((a) => a.name),
    died: state.actors.filter((a) => a.dead)
      .map((a) => ({ name: a.name, cause: a.deathCause || "died" })),
  };
}
export function finishGame(state: SimState, via: EndingVia, cause: string,
  dog: boolean, events: SimEvent[]): void {
  if (state.escape.over) return;
  state.escape.ending = endingFacts(state, via, cause, dog);
  state.escape.over = true;
  events.push({ type: "gameOver", via, cause });
}
// Boarded actors leave the island (fate rescued); whoever stays
// is left behind at the usual conduct cost when the hero goes,
// and sending companions while staying is credited (old
// boardRescue/finishRaftEscape shared tail).
export function markBoarded(state: SimState, boarded: ActorState[],
  events: SimEvent[], how: string): ActorState[] {
  const hero = heroOf(state);
  const left = livingParty(state).filter((a) => !boarded.includes(a));
  const heroBoarded = hero !== undefined && boarded.includes(hero);
  if (heroBoarded && left.length) {
    recordConduct(state, "leftBehind", { targets: left }, events);
    for (const a of left) {
      if (refusesToLeave(a.rel, a.traits)) {
        applyRelEvent(a, "leftBehind", 0.5);
        note(events, a, `${a.name} has to be held back from the ${how}.`);
      }
    }
  }
  if (!heroBoarded && boarded.length) {
    recordConduct(state, "rescueCompanion",
      { targets: left.filter((a) => a !== hero) }, events);
  }
  for (const a of boarded) {
    a.fate = "rescued";
    a.fateStep = state.step;
    a.task = null;
    a.queue = [];
    a.order = null;
    a.action = null;
    a.asleep = false;
  }
  const player = state.players[0];
  if (player) {
    player.companionIds = player.companionIds
      .filter((id) => !boarded.some((a) => a.id === id));
  }
  return left;
}
export const dogBoardsAt = (state: SimState, x: number, y: number): boolean =>
  state.dog.state === "tamed" && state.dog.hp > 0 &&
  state.entities.some((e) => e.kind === "dog" && distTo({ x: e.x, y: e.y } as ActorState, x, y) <= RAFT_GATHER);

// ---- Seen signals ----
// A seen signal is counted and noted. The third one no longer
// brings a ship or a boat (rescue removed, RESCUE-2a); signals
// themselves go in RESCUE-2b.
export function seenSignal(state: SimState, actor: ActorState,
  via: "signal" | "flash", events: SimEvent[]): void {
  const day = dayAtStep(state.step);
  if (!state.escape.signalDays.includes(day)) {
    state.escape.signalDays = [...state.escape.signalDays, day].slice(-ESCAPE_SIGNALS);
  }
  note(events, actor, via === "flash"
    ? "Far out, the sail dips in answer to your flash."
    : "A ship dips its flag at your smoke.");
}

export interface BoardCandidate {
  id: number; name: string; hero: boolean; here: boolean; dist: number;
}
export function raftCandidates(state: SimState): BoardCandidate[] {
  const raft = raftEntity(state);
  if (!raft) return [];
  const hero = heroOf(state);
  return livingParty(state).map((a) => ({
    id: a.id, name: a.name, hero: a === hero,
    dist: distTo(a, raft.x, raft.y), here: distTo(a, raft.x, raft.y) <= RAFT_GATHER,
  }));
}

// ---- Per-step escape upkeep ----
// Drying batches move with the weather/smoke rate (old tick.js
// rack ageing, garden-style doneStep shift), ready and rotted
// notes once; a ship sighting is
// noted at dawn; nobody left alive ends the tale.
export function updateEscape(state: SimState, events: SimEvent[]): void {
  if (state.step > 0 && state.step % STEPS_PER_DAY === 0 &&
    shipDay(state.seed, dayAtStep(state.step)) && !state.escape.over) {
    note(events, null, SAIL_NOTE);
  }
  const hero = heroOf(state);
  if (!state.escape.over && hero && livingParty(state).length === 0) {
    const cause = hero.deathCause ||
      (hero.fate === "rescued" ? "rescued" : "died");
    finishGame(state, hero.fate === "rescued" ? "raft" : "death",
      cause, false, events);
  }
}
