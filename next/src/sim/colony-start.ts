// Colony C-6 flip (colony-plan.md): first-day flow, direct-save
// migration and a sane new household. Colony is always on in a
// real game: boot migrates old saves (ensureColony) and new
// games start here (newColonyGame). Beta owns naming/list UI.
import { KIN_PACK, KIN_TOOLS } from "../rules/household.ts";
import { isNightAtStep } from "../rules/weather.ts";
import {
  addColonyTask, setStockTarget, stockOf,
} from "./colony.ts";
import { colonists, hostOf } from "./colony-roster.ts";
import { recruitCandidate } from "./companions.ts";
import type { SimEvent } from "./events.ts";
export const FIRST_WORDS = "\"You are cold. I could help with that. I am in here with you.\"";
import { addItem } from "./inventory.ts";
import type { ActorState, SimState } from "./state.ts";
import { createState, livingParty } from "./state.ts";
import { startVillage } from "./village-start.ts";

// Kin asks, colony grammar: the list does the work, kin name the
// need. One at a time, each ends when the household has done it.
export const COLONY_ASKS = ["wood", "fire", "food", "sleep"] as const;
export type ColonyAsk = (typeof COLONY_ASKS)[number];
export const COLONY_ASK_LINES: Readonly<Record<ColonyAsk, string>> = {
  wood: "We are short of wood. Put felling on the list?",
  fire: "The hearth is cold. Someone should light it before dark.",
  food: "The stores are thin. Set us gathering and fishing?",
  sleep: "Night is coming. Set who watches, and who sleeps.",
};

const cleanName = (name: unknown): string =>
  typeof name === "string" ? name.trim().slice(0, 30) : "";
const foodOf = (state: SimState): number =>
  ["cooked", "fish", "berries", "dried"].reduce(
    (n, item) => n + stockOf(state, item), 0);
const asker = (state: SimState): ActorState | undefined =>
  colonists(state).find((a) => a.id !== hostOf(state)?.id);

// Naming (Beta's first-day sheet): household, host, voice.
// Blank names are refused, never wipe a name.
export function nameHousehold(state: SimState, name: string): boolean {
  const clean = cleanName(name);
  if (!clean) return false;
  state.colony.name = clean;
  return true;
}
export function nameHost(state: SimState, name: string): boolean {
  const clean = cleanName(name);
  const host = hostOf(state);
  if (!host || !clean) return false;
  host.name = clean;
  return true;
}
export function nameVoice(state: SimState, name: string): boolean {
  const clean = cleanName(name);
  if (!clean) return false;
  state.daimonName = clean;
  return true;
}

// The starter list the manager bot proved (C-5): hearth first,
// then stock targets scaled per head. Seeds only an empty list,
// so a migrated save keeps whatever list it already had.
export function seedStarterList(state: SimState): boolean {
  if (state.colony.tasks.length) {
    return false;
  }
  const size = Math.max(1, colonists(state).length);
  addColonyTask(state, "stoke", 9);
  addColonyTask(state, "fire", 8);
  setStockTarget(state, "chop", "wood", 8 * size, 8);
  setStockTarget(state, "cook", "cooked", 3 * size, 7);
  setStockTarget(state, "fish", "fish", 3 * size, 6);
  setStockTarget(state, "forage", "berries", 6 * size, 5);
  return true;
}

// Roster defaults for a fresh household: host sleeps at dusk,
// kin watches first half, third is threshold (manager-proved).
function seedRoster(state: SimState): void {
  const colony = state.colony;
  colony.roster ??= {};
  colonists(state).forEach((a, i) => {
    colony.roster![a.id] ??= i === 1 ? "watch" : i === 2 ? "threshold" : "dusk";
  });
}

export interface ColonyStartOptions {
  household?: string; hostName?: string; voiceName?: string;
  attritionGuard?: boolean;
}

// Begin the colony first day: names, starter list, roster,
// kin asks. Idempotent: a second call keeps names/list/asks.
export function beginColonyFirstDay(
  state: SimState, opts: ColonyStartOptions = {},
): boolean {
  if (opts.household) nameHousehold(state, opts.household);
  if (opts.hostName) nameHost(state, opts.hostName);
  if (opts.voiceName) nameVoice(state, opts.voiceName);
  if (opts.attritionGuard !== undefined) {
    setAttritionGuard(state, opts.attritionGuard);
  }
  state.colony.realGame = true; // a real game, not a fixture
  seedStarterList(state);
  seedRoster(state);
  state.colony.firstDay ??= {
    ask: 0, said: -1, spoke: false,
    wood: stockOf(state, "wood"), food: foodOf(state),
  };
  return true;
}

export interface ColonyFirstDayView {
  active: boolean; ask: ColonyAsk | null; line: string;
  asker: { id: number; name: string } | null;
  household: string; host: string; voice: string;
  tasks: number; targets: Record<string, number>;
}
// Read model for Beta's first-day sheet; derived, read-only.
export function colonyFirstDayView(state: SimState): ColonyFirstDayView {
  const day = state.colony.firstDay;
  const ask = day ? COLONY_ASKS[day.ask] ?? null : null;
  const kin = ask ? asker(state) : undefined;
  return {
    active: ask !== null, ask,
    line: ask && kin ? `${kin.name}: ${COLONY_ASK_LINES[ask]}` : "",
    asker: kin ? { id: kin.id, name: kin.name } : null,
    household: state.colony.name ?? "",
    host: hostOf(state)?.name ?? "",
    voice: state.daimonName ?? "",
    tasks: state.colony.tasks.length,
    targets: { ...state.colony.targets },
  };
}

function askDone(state: SimState, ask: ColonyAsk): boolean {
  const day = state.colony.firstDay;
  if (!day) return true;
  switch (ask) {
    case "wood": return stockOf(state, "wood") > day.wood;
    case "fire":
      return state.entities.some((e) => e.kind === "campfire" && e.lit);
    case "food": return foodOf(state) > day.food;
    case "sleep": return colonists(state).some((a) => a.asleep) ||
      isNightAtStep(state.step);
  }
}

// Step hook (step.ts): advance asks, kin speaks each once, the
// voice breaks its silence at night through the host.
export function updateColonyFirstDay(state: SimState, events: SimEvent[]): void {
  const day = state.colony.firstDay;
  const host = hostOf(state);
  if (!day || !host || host.dead) return;
  if (!day.spoke && isNightAtStep(state.step)) {
    day.spoke = true;
    events.push({ type: "note", actor: host.id, text: FIRST_WORDS });
  }
  const ask = COLONY_ASKS[day.ask];
  if (ask && askDone(state, ask)) day.ask += 1;
  const next = COLONY_ASKS[day.ask];
  const kin = asker(state);
  if (next && kin && day.said !== day.ask) {
    day.said = day.ask;
    events.push({ type: "note", actor: kin.id,
      text: `${kin.name}: ${COLONY_ASK_LINES[next]}` });
  }
}

// Boot entry: an old direct/disabled save was migrated by
// parseSave (hero = host, village/stores/eras untouched,
// migratedStep stamped); here the starter list/roster seed if
// empty and a mid-game save skips the first-day asks. Already-
// colony saves keep list/roster/names/ask progress. True when
// this boot seeded a migrated save's first day as done.
export function ensureColony(state: SimState): boolean {
  const migrated = state.colony.migratedStep !== undefined;
  if (state.colony.firstDay !== undefined && !migrated) {
    state.colony.realGame = true; // boot of a real (pre-marker) save
    return false; // already begun: list/roster as saved
  }
  // A migrated save may already carry firstDay (a disabled
  // colony kept its asks): seed starter list/roster if empty
  // and skip the asks mid-game, exactly as a fresh migration
  // does, then clear the stamp so boot seeding runs once
  // (validate-2: it used to return early and seed nothing).
  beginColonyFirstDay(state);
  delete state.colony.migratedStep;
  if (state.step > 0 && state.colony.firstDay) {
    state.colony.firstDay.ask = COLONY_ASKS.length;
    state.colony.firstDay.spoke = true;
    return migrated;
  }
  return false;
}

// A sane new colony household of three: host + kin in the house
// (village start) + one day-one neighbour, kin-packed, starter
// list and roster seeded. Deterministic from the seed.
export function newColonyGame(
  seed: number, opts: ColonyStartOptions = {},
): SimState {
  const state = createState(seed);
  const hero = state.actors[0] as ActorState;
  if (opts.hostName) hero.name = cleanName(opts.hostName) || hero.name;
  startVillage(state, []);
  if (livingParty(state).length < 3) {
    // Seeding the 3rd household member is exempt from the
    // recruitment outlook; any other pick is not (validate-2).
    const joined = recruitCandidate(state, 0, [],
      { seedHousehold: livingParty(state).length === 2 });
    if ("actor" in joined) {
      joined.actor.stance = "work";
      for (const [item, n] of Object.entries(KIN_PACK)) {
        addItem(state, joined.actor, item, n, []);
      }
      for (const [tool, uses] of Object.entries(KIN_TOOLS)) {
        joined.actor.tools[tool] = uses;
      }
    }
  }
  for (const a of colonists(state)) if (a.id !== hero.id) a.stance = "work";
  beginColonyFirstDay(state, opts);
  return state;
}

// Size-3 attrition tuning OPTION (default off): while on and
// the living household is 3 or fewer, the dark's tear is halved
// (same as a watcher's guard; they do not stack). Colony only.
export function setAttritionGuard(state: SimState, on: boolean): boolean {
  if (on) state.colony.attritionGuard = true;
  else delete state.colony.attritionGuard;
  return true;
}
