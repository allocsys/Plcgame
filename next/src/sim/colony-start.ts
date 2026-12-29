// Colony C-6 flip (colony-plan.md): first-day flow, direct-save
// migration and a sane new household. Colony is always on in a
// real game: boot migrates old saves (ensureColony) and new
// games start here (newColonyGame). Beta owns naming/list UI.
import { KIN_PACK, KIN_TOOLS } from "../rules/household.ts";
import { isNightAtStep } from "../rules/weather.ts";
import {
  addColonyTask, setStockTarget, startColony, stockOf,
} from "./colony.ts";
import { colonyOn, colonists, hostOf } from "./colony-roster.ts";
import { recruitCandidate } from "./companions.ts";
import { enterNewPlay } from "./enter-play.ts";
import type { SimEvent } from "./events.ts";
import { FIRST_WORDS } from "./first-day.ts";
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
// Colony only; blank names are refused, never wipe a name.
export function nameHousehold(state: SimState, name: string): boolean {
  const clean = cleanName(name);
  if (!colonyOn(state) || !state.colony || !clean) return false;
  state.colony.name = clean;
  return true;
}
export function nameHost(state: SimState, name: string): boolean {
  const clean = cleanName(name);
  const host = colonyOn(state) ? hostOf(state) : undefined;
  if (!host || !clean) return false;
  host.name = clean;
  return true;
}
export function nameVoice(state: SimState, name: string): boolean {
  const clean = cleanName(name);
  if (!colonyOn(state) || !clean) return false;
  state.daimonName = clean;
  return true;
}

// The starter list the manager bot proved (C-5): hearth first,
// then stock targets scaled per head. Seeds only an empty list,
// so a migrated save keeps whatever list it already had.
export function seedStarterList(state: SimState): boolean {
  if (!colonyOn(state) || !state.colony || state.colony.tasks.length) {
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
  const colony = state.colony as NonNullable<SimState["colony"]>;
  colony.roster ??= {};
  colonists(state).forEach((a, i) => {
    colony.roster![a.id] ??= i === 1 ? "watch" : i === 2 ? "threshold" : "dusk";
  });
}

export interface ColonyStartOptions {
  household?: string; hostName?: string; voiceName?: string;
  attritionGuard?: boolean;
}

// Begin the colony first day on an already-colony state: names,
// starter list, roster, kin asks. Idempotent: a second call
// keeps names/list/ask progress. False in direct mode.
export function beginColonyFirstDay(
  state: SimState, opts: ColonyStartOptions = {},
): boolean {
  if (!colonyOn(state) || !state.colony) return false;
  if (opts.household) nameHousehold(state, opts.household);
  if (opts.hostName) nameHost(state, opts.hostName);
  if (opts.voiceName) nameVoice(state, opts.voiceName);
  if (opts.attritionGuard !== undefined) {
    setAttritionGuard(state, opts.attritionGuard);
  }
  seedStarterList(state);
  seedRoster(state);
  delete state.firstDay; // direct asks never run in colony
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
  const day = state.colony?.firstDay;
  const ask = colonyOn(state) && day ? COLONY_ASKS[day.ask] ?? null : null;
  const kin = ask ? asker(state) : undefined;
  return {
    active: ask !== null, ask,
    line: ask && kin ? `${kin.name}: ${COLONY_ASK_LINES[ask]}` : "",
    asker: kin ? { id: kin.id, name: kin.name } : null,
    household: state.colony?.name ?? "",
    host: hostOf(state)?.name ?? "",
    voice: state.daimonName ?? "",
    tasks: state.colony?.tasks.length ?? 0,
    targets: { ...(state.colony?.targets ?? {}) },
  };
}

function askDone(state: SimState, ask: ColonyAsk): boolean {
  const day = state.colony?.firstDay;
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
  const day = colonyOn(state) ? state.colony?.firstDay : undefined;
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

// Direct save -> colony (plan §9): hero becomes host, village,
// stores, eras and packs persist untouched (nothing is rebuilt).
// An existing disabled colony keeps its list/roster/names; an
// empty list gets the starter list. Mid-game saves skip the
// first-day asks (marked done, voice already spoke). False if
// already colony. Boot calls this via ensureColony (C-6 flip);
// the attrition guard stays off across the flip.
export function migrateToColony(
  state: SimState, opts: ColonyStartOptions = {},
): boolean {
  if (colonyOn(state)) return false;
  const hero = state.actors[0];
  if (!hero) return false;
  const prior = state.colony;
  startColony(state, hero.id);
  const colony = state.colony as NonNullable<SimState["colony"]>;
  if (prior) {
    colony.tasks = prior.tasks; colony.targets = prior.targets;
    colony.nextTaskId = prior.nextTaskId;
    colony.roster = prior.roster; colony.name = prior.name;
    delete colony.attritionGuard; // flip decision: guard off
  }
  colony.migratedStep = state.step;
  beginColonyFirstDay(state, opts);
  if (state.step > 0 && colony.firstDay) {
    colony.firstDay.ask = COLONY_ASKS.length;
    colony.firstDay.spoke = true;
  }
  return true;
}

// Boot entry (C-6 flip): every real game is colony. A direct
// or flag-off save migrates (hero = host); an already-colony
// save is untouched except the host self-serves. True if this
// boot migrated the save.
export function ensureColony(state: SimState): boolean {
  if (migrateToColony(state)) return true;
  state.heroAuto = true;
  return false;
}

// A sane new colony household of three: host + kin in the house
// (village start) + one day-one neighbour, kin-packed, starter
// list and roster seeded. Deterministic from the seed. This is
// the new-game entry since the C-6 flip; createState remains
// the raw/scenario constructor (C-7 trim list).
export function newColonyGame(
  seed: number, opts: ColonyStartOptions = {},
): SimState {
  const state = createState(seed);
  enterNewPlay(state);
  const hero = state.actors[0] as ActorState;
  if (opts.hostName) hero.name = cleanName(opts.hostName) || hero.name;
  startVillage(state, []);
  startColony(state, hero.id);
  if (livingParty(state).length < 3) {
    const joined = recruitCandidate(state, 0, []);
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
  if (!colonyOn(state) || !state.colony) return false;
  if (on) state.colony.attritionGuard = true;
  else delete state.colony.attritionGuard;
  return true;
}
