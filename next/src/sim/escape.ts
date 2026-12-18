// Raft, rescue and endings in the sim (S6-T1 part B), ported
// from engine/actors/voyage.js + rescue.js and acts-rescue.js:
// departure is a party choice (who boards, who stays, supplies
// aboard, each companion's consent), the voyage is seeded (one
// roll, then a lost-at-sea roll per boarded actor), the third
// seen signal opens a boat window for a party and rescues a
// lone hero at once, and the ending names who boarded, stayed
// and died. Numbers in rules/escape.ts.

import { refusesToLeave } from "../rules/bonds.ts";
import type { EndingState, EndingVia } from "../rules/escape.ts";
import {
  ESCAPE_SIGNALS, RAFT_GATHER, RESCUE, SAIL_NOTE, dryRate, shipDay,
} from "../rules/escape.ts";
import { itemDef } from "../rules/items.ts";
import { STEPS_PER_DAY, dayAtStep, ticksToSteps } from "../rules/time-scale.ts";
import { wxAtStep } from "../rules/weather.ts";
import { buildingNear } from "./camp.ts";
import { tileCodeAt } from "./context.ts";
import type { SimEvent } from "./events.ts";
import { applyRelEvent, recordConduct } from "./relations.ts";
import { nextFloat } from "./rng.ts";
import type { ActorState, EntityState, SimState } from "./state.ts";
import { companionsOf, heroOf, livingParty } from "./state.ts";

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
  state.escape.rescue = null;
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
  state.entities.some((e) => e.kind === "dog" && distTo({ x: e.x, y: e.y } as ActorState, x, y) <= RESCUE.gather);

// ---- Seen signals and the boat window ----
// A seen signal counts; on the third, a lone hero is rescued
// at once and a party gets the boat window (old seenSignal).
export function seenSignal(state: SimState, actor: ActorState,
  via: "signal" | "flash", events: SimEvent[]): void {
  const day = dayAtStep(state.step);
  if (!state.escape.signalDays.includes(day)) {
    state.escape.signalDays = [...state.escape.signalDays, day].slice(-ESCAPE_SIGNALS);
  }
  const n = state.escape.signalDays.length;
  if (n < ESCAPE_SIGNALS) {
    note(events, actor, via === "flash"
      ? `Far out, the sail dips in answer to your flash (${n}/${ESCAPE_SIGNALS}).`
      : `A ship dips its flag at your smoke (${n}/${ESCAPE_SIGNALS}).`);
    return;
  }
  const alive = livingParty(state);
  if (alive.length < 2) {
    const hero = heroOf(state);
    if (hero) markBoarded(state, [hero], events, "boat");
    note(events, actor, via === "flash"
      ? "The third ship to catch your flash turns for shore. You are rescued!"
      : "The third ship to see your smoke turns for shore. You are rescued!");
    finishGame(state, via, "rescued", dogBoardsAt(state, actor.x, actor.y), events);
    return;
  }
  const room = alive.length - 1 + (nextFloat(state) < RESCUE.fullChance ? 1 : 0);
  state.escape.rescue = {
    untilStep: state.step + ticksToSteps(RESCUE.waitTicks),
    room, x: actor.x, y: actor.y, via,
  };
  note(events, actor,
    `The third ship turns for shore and lowers a boat — room for ${room} of ` +
    `${alive.length}, and it will wait about ${RESCUE.waitTicks} hours at the ` +
    "signal point. Gather everyone here and choose who boards.");
}

export interface BoardCandidate {
  id: number; name: string; hero: boolean; here: boolean; dist: number;
}
export function rescueCandidates(state: SimState): BoardCandidate[] {
  const boat = state.escape.rescue;
  if (!boat) return [];
  const hero = heroOf(state);
  return livingParty(state).map((a) => ({
    id: a.id, name: a.name, hero: a === hero,
    dist: distTo(a, boat.x, boat.y), here: distTo(a, boat.x, boat.y) <= RESCUE.gather,
  }));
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

// Board the chosen actors (old boardRescue). Hero boards: the
// game ends. Hero stays: the boarded are rescued, another
// signal is needed for the rest. Returns a refusal or null.
export function boardRescue(state: SimState, ids: number[],
  events: SimEvent[]): string | null {
  const boat = state.escape.rescue;
  if (!boat || state.escape.over) return "No boat is waiting.";
  if (state.step >= boat.untilStep) return "The boat has gone.";
  const alive = livingParty(state);
  const wanted = [...new Set(ids)];
  const boarded = alive.filter((a) => wanted.includes(a.id));
  if (!boarded.length || boarded.length !== wanted.length) return "Choose who boards.";
  if (boarded.length > boat.room) return `The boat has room for ${boat.room}.`;
  const away = boarded.filter((a) => distTo(a, boat.x, boat.y) > RESCUE.gather);
  if (away.length) return `${(away[0] as ActorState).name} is not at the signal point yet.`;
  const hero = heroOf(state);
  const heroBoarded = hero !== undefined && boarded.includes(hero);
  const dog = heroBoarded && dogBoardsAt(state, boat.x, boat.y);
  const left = markBoarded(state, boarded, events, "boat");
  const via = boat.via;
  state.escape.rescue = null;
  if (heroBoarded) {
    note(events, hero ?? null, "The boat pulls away from the island" +
      (left.length
        ? `, and ${names(left)} watch${left.length > 1 ? "" : "es"} from the shore.`
        : "."));
    if (dog) note(events, null, `${state.dog.name} scrambled aboard too.`);
    finishGame(state, via, "rescued", dog, events);
  } else {
    state.escape.signalDays = state.escape.signalDays.slice(-2);
    note(events, null, `${names(boarded)} sail${boarded.length > 1 ? "" : "s"} away. ` +
      "You stay. Another signal, another ship, for whoever is left.");
  }
  return null;
}

// Wave the boat off, or let the window run out (old
// dismissRescue): signal count drops to two, party judges it.
export function dismissRescue(state: SimState, events: SimEvent[],
  expired = false): string | null {
  if (!state.escape.rescue || state.escape.over) return "No boat is waiting.";
  state.escape.rescue = null;
  state.escape.signalDays = state.escape.signalDays.slice(-2);
  for (const a of companionsOf(state)) applyRelEvent(a, "planFailed", 0.5);
  note(events, null, expired
    ? "The boat waited as long as it could, then pulled away without you."
    : "You wave the boat off. Another signal, another ship — if one comes.");
  return null;
}

// ---- Per-step escape upkeep ----
// Drying batches move with the weather/smoke rate (old tick.js
// rack ageing, garden-style doneStep shift), ready and rotted
// notes once; the boat window expires; a ship sighting is
// noted at dawn; nobody left alive ends the tale.
export function updateEscape(state: SimState, events: SimEvent[]): void {
  const wx = wxAtStep(state.seed, state.step);
  const sunny = ["clear", "calm", "heat"].includes(wx.code);
  for (const rack of state.entities) {
    if (rack.kind !== "rack" || !rack.drying.length) continue;
    const smoke = state.entities.some((e) => e.kind === "campfire" && e.lit &&
      Math.abs(Math.floor(e.x) - Math.floor(rack.x)) +
      Math.abs(Math.floor(e.y) - Math.floor(rack.y)) <= 1);
    const firepit = buildingNear(state, "firepit", rack.x, rack.y, 1.6) !== null;
    const rate = dryRate({ weatherDry: wx.dry, sunny,
      onSand: tileCodeAt(state, rack.x, rack.y) === "S",
      smokeFire: smoke, firepit });
    const goneTicks = itemDef("dried")?.life?.gone ?? 240;
    rack.drying = rack.drying.filter((batch) => {
      if (state.step >= batch.doneStep + ticksToSteps(goneTicks) / Math.max(0.1, wx.spoil)) {
        note(events, null, `The dried ${batch.kind} on the rack has rotted.`);
        return false;
      }
      const wasReady = state.step - 1 >= batch.doneStep;
      if (state.step < batch.doneStep) batch.doneStep -= rate - 1;
      if (!wasReady && state.step >= batch.doneStep) {
        note(events, null, `The ${batch.kind} on the rack has dried.`);
      }
      return true;
    });
  }
  const boat = state.escape.rescue;
  if (boat && state.step >= boat.untilStep) dismissRescue(state, events, true);
  if (state.step > 0 && state.step % STEPS_PER_DAY === 0 &&
    shipDay(state.seed, dayAtStep(state.step)) && !state.escape.over) {
    note(events, null, SAIL_NOTE);
  }
  const hero = heroOf(state);
  if (!state.escape.over && hero && livingParty(state).length === 0) {
    const cause = hero.deathCause ||
      (hero.fate === "rescued" ? "rescued" : "died");
    finishGame(state, hero.fate === "rescued" ? "signal" : "death",
      cause, false, events);
  }
}
