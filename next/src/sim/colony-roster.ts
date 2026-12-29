// Colony C-3 roster + recruitment rules (colony-plan.md): pure
// functions of state, no colony.ts import, so needs/companions
// can read them without an import cycle. Alerts live in
// colony-night.ts and re-export this surface for Beta.
import { PARTY_CAP } from "../rules/companions.ts";
import { WOOD } from "../rules/fire.ts";
import { itemDef } from "../rules/items.ts";
import { tickOfDayAtStep } from "../rules/time-scale.ts";
import { SEASONS, seasonAtStep } from "../rules/weather.ts";
import { countOf } from "./inventory.ts";
import type { ActorId, ActorState, NightPreset, SimState } from "./state.ts";
import { livingParty } from "./state.ts";
import { entitiesOfKind } from "./spatial.ts";

export type { NightPreset };
export const colonyOn = (state: SimState): boolean =>
  state.colony?.enabled === true;
// C-6 prep attrition option: on + household <= 3 (dark.ts).
export const attritionGuardOn = (state: SimState): boolean =>
  colonyOn(state) && state.colony?.attritionGuard === true &&
  livingParty(state).length <= 3;

// The daimon's host (C-4): colony.hostId is authoritative in
// colony mode, actors[0] in direct. May be dead (death/leap
// flows read the fallen host); undefined only with no actors.
export function hostOf(state: SimState): ActorState | undefined {
  if (!colonyOn(state)) return state.actors[0];
  return state.actors.find((a) => a.id === state.colony?.hostId) ?? state.actors[0];
}
export const isHost = (state: SimState, actor: ActorState): boolean =>
  hostOf(state)?.id === actor.id;
// Everyone living who is not the host: witnesses, mates, leap pool.
export const hostOthers = (state: SimState): ActorState[] =>
  livingParty(state).filter((a) => !isHost(state, a));

// Living colonists, cap applied (C-2; here so defence/night
// modules need no colony.ts import cycle).
export const colonists = (state: SimState): ActorState[] =>
  livingParty(state).slice(0, state.colony?.cap ?? 6);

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
  if (!colonyOn(state) || !NIGHT_PRESETS.includes(preset)) return false;
  (state.colony as NonNullable<SimState["colony"]>).roster ??= {};
  (state.colony as NonNullable<SimState["colony"]>).roster![actor] = preset;
  return true;
}

export function nightPresetOf(state: SimState, actor: ActorId): NightPreset {
  return state.colony?.roster?.[actor] ?? "dusk";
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
  if (!colonyOn(state)) return "day";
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
// phase flips to day and needs.ts checks both). 100 = direct.
export function rosterWakeEnergy(state: SimState, actor: ActorState): number {
  if (!colonyOn(state)) return 100;
  return nightPresetOf(state, actor.id) === "threshold" ? ROSTER.wakeAt : 100;
}
export function rosterWantsWake(state: SimState, actor: ActorState): boolean {
  return colonyOn(state) && actor.asleep &&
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
// Colony cap 6 (plan §8); direct stays PARTY_CAP 3. Arrivals
// thin out as the household grows and a join needs stores to
// feed the extra mouth: hunger drains ~34/day awake+asleep and
// a fish restores 14, so ~2.4 food/head/day -- JOIN_FOOD 3 is
// just over a day's buffer, outlook warns under 2/head.
export const JOIN_FOOD_PER_HEAD = 3;
export function partyCapFor(state: SimState): number {
  return colonyOn(state)
    ? Math.min(state.colony?.cap ?? 6, 6) : PARTY_CAP;
}
export function arrivalFactor(state: SimState): number {
  const size = livingParty(state).length;
  if (!colonyOn(state)) return size >= PARTY_CAP ? 0.25 : 1;
  return [1, 1, 1, 0.6, 0.4, 0.25][Math.min(size, 5)] as number;
}
// Packs + storage pits (E-1: stored food is still stores).
export const partyFoodOf = (state: SimState): number =>
  livingParty(state).reduce((n, a) => n + Object.keys(a.inv).reduce(
    (m, k) => m + (itemDef(k)?.eat ? countOf(a, k) : 0), 0), 0) +
  entitiesOfKind(state, "storage").reduce((n, e) =>
    n + e.stored.reduce((m, s) => m + (itemDef(s.item)?.eat ? s.count : 0), 0), 0);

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
  if (!slots) reason = colonyOn(state) ? "the colony is full" : "the party is full";
  else if (colonyOn(state) && food < (size + 1) * JOIN_FOOD_PER_HEAD) {
    reason = `stores too thin: ${food} food for ${size + 1} mouths ` +
      `(want ${(size + 1) * JOIN_FOOD_PER_HEAD})`;
  } else if (colonyOn(state) && beds < size + 1) {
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
