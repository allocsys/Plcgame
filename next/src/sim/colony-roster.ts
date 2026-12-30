// Colony C-3 roster + recruitment rules (colony-plan.md): pure
// functions of state, no colony.ts import, so needs/companions
// can read them without an import cycle. Alerts live in
// colony-night.ts and re-export this surface for Beta.
import { WOOD } from "../rules/fire.ts";
import { itemDef } from "../rules/items.ts";
import { tickOfDayAtStep } from "../rules/time-scale.ts";
import { SEASONS, seasonAtStep } from "../rules/weather.ts";
import { countOf } from "./inventory.ts";
import type { ActorId, ActorState, NightPreset, SimState } from "./state.ts";
import { livingParty } from "./state.ts";
import { entitiesOfKind } from "./spatial.ts";

export type { NightPreset };
// C-6 prep attrition option: on + household <= 3 (dark.ts).
export const attritionGuardOn = (state: SimState): boolean =>
  state.colony.attritionGuard === true && livingParty(state).length <= 3;

// The daimon's host (C-4): colony.hostId is authoritative. May
// be dead (death/leap flows read the fallen host); undefined
// only with no actors.
export function hostOf(state: SimState): ActorState | undefined {
  return state.actors.find((a) => a.id === state.colony.hostId) ?? state.actors[0];
}
export { colonyBegun } from "./state.ts";
import { colonyBegun } from "./state.ts";
// Recruitment guard scope (validate-2 follow-up): only a real
// game (newColonyGame / boot ensureColony / a begun colony
// save) is guarded. startColony is the manager/test entry --
// its fixtures recruit and roll arrivals on empty stores by
// design, and guarding them rewrote balance trajectories.
export const recruitmentGuarded = (state: SimState): boolean =>
  colonyBegun(state) && state.colony.realGame === true;
export const isHost = (state: SimState, actor: ActorState): boolean =>
  hostOf(state)?.id === actor.id;
// Everyone living who is not the host: witnesses, mates, leap pool.
export const hostOthers = (state: SimState): ActorState[] =>
  livingParty(state).filter((a) => !isHost(state, a));

// Living colonists, cap applied (C-2; here so defence/night
// modules need no colony.ts import cycle).
export const colonists = (state: SimState): ActorState[] =>
  livingParty(state).slice(0, state.colony.cap);

export const NIGHT_PRESETS: readonly NightPreset[] = ["dusk", "watch", "threshold"];

// ---- Night roster -------------------------------------------------
// dusk:      bed when dusk starts, up at dawn (or fully rested).
// watch:     awake the first half of the night (fire/guard work
//            outranks the list), bed at mid-night, up at dawn.
// threshold: bed when energy falls under SLEEP_AT once dusk has
//            begun, up at WAKE_AT -- an early riser, not dawn-bound.
export const ROSTER = { sleepAt: 35, wakeAt: 85, score: 95 } as const;

export function setNightPreset(
  state: SimState, actor: ActorId, preset: NightPreset,
): boolean {
  if (!NIGHT_PRESETS.includes(preset)) return false;
  state.colony.roster ??= {};
  state.colony.roster[actor] = preset;
  return true;
}

export function nightPresetOf(state: SimState, actor: ActorId): NightPreset {
  return state.colony.roster?.[actor] ?? "dusk";
}

// Season windows in tick-of-day (0 = 06:00): dusk fade, full
// night from nightFrom, dawn fade ending at 24.
export interface NightWindows {
  duskFrom: number; nightFrom: number; midNight: number; dawnFrom: number;
}
export function nightWindows(state: SimState): NightWindows {
  const s = SEASONS[seasonAtStep(state.step)];
  return {
    duskFrom: s.dusk[0], nightFrom: s.nightFrom,
    midNight: (s.nightFrom + 24) / 2, dawnFrom: s.dawn[0],
  };
}

export type RosterPhase = "day" | "watch" | "sleep";
// What the roster wants this colonist doing right now.
export function rosterPhase(state: SimState, actor: ActorState): RosterPhase {
  const h = tickOfDayAtStep(state.step);
  const w = nightWindows(state);
  switch (nightPresetOf(state, actor.id)) {
    case "watch":
      if (h >= w.nightFrom && h < w.midNight) return "watch";
      return h >= w.midNight ? "sleep" : "day";
    case "threshold":
      return h >= w.duskFrom && actor.needs.energy < ROSTER.sleepAt
        ? "sleep" : "day";
    default: // dusk
      return h >= w.duskFrom ? "sleep" : "day";
  }
}

// Energy at which a roster sleeper wakes on their own; dawn
// wakes dusk/watch sleepers first if it comes earlier (the
// phase flips to day and needs.ts checks both).
export function rosterWakeEnergy(state: SimState, actor: ActorState): number {
  return nightPresetOf(state, actor.id) === "threshold" ? ROSTER.wakeAt : 100;
}
export function rosterWantsWake(state: SimState, actor: ActorState): boolean {
  return colonyBegun(state) && actor.asleep &&
    rosterPhase(state, actor) === "day" &&
    tickOfDayAtStep(state.step) < nightWindows(state).duskFrom;
}

// Beds + shelter places vs colonists: who would sleep rough.
export function bedPlaces(state: SimState): number {
  let places = entitiesOfKind(state, "bed").length;
  for (const e of entitiesOfKind(state, "shelter")) places += e.cap;
  return places;
}

// ---- Recruitment --------------------------------------------------
// Colony cap 6 (plan §8). Arrivals thin out as the household
// grows and a join needs stores to feed the extra mouth. The
// guard counts food value (eat.gain summed), not pieces: hunger
// drains ~34/day and a fish restores 14, so 3 fish/head is
// 42 gain/head, just over a day's buffer. Counting pieces let
// 3 teas (gain 2) pass as a day's stores and failed 2 stews.
export const FISH_GAIN = itemDef("fish")?.eat?.gain ?? 14;
export const JOIN_GAIN_PER_HEAD = 3 * FISH_GAIN; // 42: 3 fish/head
export function partyCapFor(state: SimState): number {
  return Math.min(state.colony.cap, 6);
}
export function arrivalFactor(state: SimState): number {
  const size = livingParty(state).length;
  return [1, 1, 1, 0.6, 0.4, 0.25][Math.min(size, 5)] as number;
}
// Stored goods live in pits and chests alike (validate-2: chest
// contents were invisible to stock/recruitment). One shared
// helper so stockOf and partyFoodOf cannot drift apart again.
const storedEntities = (state: SimState) => [
  ...entitiesOfKind(state, "storage"), ...entitiesOfKind(state, "chest"),
];
export const storedCountOf = (state: SimState, item: string): number =>
  storedEntities(state).reduce((n, e) =>
    n + e.stored.reduce((m, s) => m + (s.item === item ? s.count : 0), 0), 0);
// Food value in packs + pits + chests, in eat.gain units.
export const partyFoodOf = (state: SimState): number =>
  livingParty(state).reduce((n, a) => n + Object.keys(a.inv).reduce(
    (m, k) => m + (itemDef(k)?.eat?.gain ?? 0) * countOf(a, k), 0), 0) +
  storedEntities(state).reduce((n, e) => n + e.stored.reduce(
    (m, s) => m + (itemDef(s.item)?.eat?.gain ?? 0) * s.count, 0), 0);

export interface RecruitmentOutlook {
  cap: number; size: number; slots: number; arrivalFactor: number;
  food: number; foodPerHead: number; beds: number;
  canRecruit: boolean; reason: string;
}
export function recruitmentOutlook(state: SimState): RecruitmentOutlook {
  const cap = partyCapFor(state);
  const size = livingParty(state).length;
  const food = partyFoodOf(state);
  const beds = bedPlaces(state);
  const slots = Math.max(0, cap - size);
  let reason = "room and stores for another";
  if (!slots) reason = "the colony is full";
  else if (food < (size + 1) * JOIN_GAIN_PER_HEAD) {
    // Show the fish equivalent: gain units alone mean nothing.
    const fish = (gain: number): string => `~${(gain / FISH_GAIN).toFixed(1)} fish`;
    reason = `stores too thin: ${food} food value (${fish(food)}) for ` +
      `${size + 1} mouths (want ${(size + 1) * JOIN_GAIN_PER_HEAD}, ` +
      `${fish((size + 1) * JOIN_GAIN_PER_HEAD)})`;
  } else if (beds < size + 1) {
    reason = `no bed place for another (${beds} for ${size})`;
  }
  return {
    cap, size, slots, arrivalFactor: arrivalFactor(state), food,
    foodPerHead: size ? food / size : food, beds,
    canRecruit: slots > 0 && reason.startsWith("room"), reason,
  };
}

// The roster candidate for the decision loop, or null (day).
// Plain data; party-decide turns stoke/fire/chop into real jobs.
export function rosterJob(
  state: SimState, actor: ActorState, fire: boolean, fireLow: boolean,
  fuelSteps = Infinity,
): { act: string; score: number; reason: string } | null {
  const phase = rosterPhase(state, actor);
  if (phase === "sleep") return { act: "sleep", score: ROSTER.score, reason: "roster bedtime" };
  if (phase !== "watch") return null;
  if (fire && (fireLow || fuelSteps < 6000)) { // top up to last past mid-night
    return countOf(actor, "wood") >= WOOD.stoke
      ? { act: "stoke", score: 87, reason: "on watch, stoking the fire" }
      : { act: "chop", score: 87, reason: "on watch, firewood for the low fire" };
  }
  if (!fire) {
    return countOf(actor, "wood") >= WOOD.fire
      ? { act: "fire", score: 87, reason: "on watch, camp needs a fire" }
      : { act: "chop", score: 81, reason: "on watch, firewood for the camp fire" };
  }
  return { act: "wait", score: 40, reason: "on watch" };
}
