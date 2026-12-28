import { countOf } from "../sim/inventory.ts";
import { WOOD, canStokeFuel } from "../rules/fire.ts";
// Party HUD model (plan.md Slice 4, S4-T4): pure functions from
// sim state to the left-edge strip and the full party sheet --
// avatar initial, colour ring, need warning, stance; per-person
// stats/traits, need bars, bond/respect/mood labels, task and
// queue, counter-offer, reaction line; conduct read, ration
// policy and crisis choice. No DOM; hud-party.ts renders it.

import { bondLabel, moodBand, respectLabel } from "../rules/bonds.ts";
import type { RationPolicy } from "../rules/conduct.ts";
import { RATION_LABELS, conductLabel, conductLine } from "../rules/conduct.ts";
import { PARTY_CAP, candidatePool } from "../rules/companions.ts";
import { isCarrier } from "../rules/infection.ts";
import { LOW } from "../rules/needs.ts";
import { reactionLine } from "../rules/persuasion.ts";
import { STEPS_PER_DAY } from "../rules/time-scale.ts";
import { ROLE_LABEL, roleExplain } from "../rules/roles.ts";
import { roleFor } from "../sim/role-bias.ts";
import { RETURN_REASON, SCOUT_REASON } from "../rules/scouting.ts";
import { siteDef } from "../rules/sites.ts";
import { tripSites } from "../sim/scouting.ts";
import { taskLabel } from "../sim/party-ai.ts";
import { proposalLabel } from "../sim/party-orders.ts";
import type { ActorState, SimState } from "../sim/state.ts";
import { companionsOf, livingParty } from "../sim/state.ts";

const COLOURS = ["#e8b04a", "#7fb069", "#6aa9e9", "#e07a5f", "#b388eb", "#4ecdc4"];
export const actorColour = (actor: ActorState): string =>
  COLOURS[Math.abs(actor.id) % COLOURS.length] as string;

const worstNeed = (actor: ActorState): number => Math.min(
  actor.needs.hunger, actor.needs.thirst, actor.needs.warmth, actor.needs.energy);
const doingOf = (actor: ActorState): string =>
  actor.dead ? "dead"
    : actor.fate === "deserted" ? "left the party"
    : actor.asleep ? "sleeping"
    : actor.task ? `${taskLabel(actor.task.act)} — ${actor.task.reason}`
    : actor.action ? taskLabel(actor.action.actionId)
    : "idle";
const progressOf = (actor: ActorState): number | null =>
  actor.action && actor.action.totalSteps > 0
    ? Math.max(0, Math.min(1, actor.action.progressSteps / actor.action.totalSteps))
    : null;

// ---- Strip (left edge) ----
export interface PartyRow {
  id: number;
  name: string;
  initial: string;
  colour: string;
  stance: string;
  role: string;
  doing: string;
  queueCount: number;
  worstNeed: number;
  // Need warning dot: a need is low, or grievance is held high.
  warning: boolean;
  progress: number | null;
  dead: boolean;
}

export function partyModel(state: SimState): PartyRow[] {
  // The dead are gone from the HUD; the death shows once in the feed.
  return state.actors.slice(1)
    .filter((actor) => actor.fate !== "deserted" && !actor.dead)
    .map((actor) => ({
      id: actor.id,
      name: actor.name,
      initial: (actor.name[0] ?? "?").toUpperCase(),
      colour: actorColour(actor),
      stance: actor.stance,
      role: ROLE_LABEL[roleFor(actor)],
      doing: doingOf(actor),
      queueCount: actor.queue.length,
      worstNeed: worstNeed(actor),
      warning: !actor.dead && (worstNeed(actor) < LOW + 15 || actor.rel.grievance >= 35),
      progress: progressOf(actor),
      dead: actor.dead,
    }));
}

// ---- Full sheet ----
export interface SheetBar { id: string; label: string; value: number; state: string }
function sheetBars(actor: ActorState): SheetBar[] {
  const hp = actor.needs.maxHp > 0 ? (actor.needs.hp / actor.needs.maxHp) * 100 : 0;
  const rows: [string, string, number][] = [
    ["hp", "Health", hp], ["hunger", "Food", actor.needs.hunger],
    ["thirst", "Water", actor.needs.thirst], ["warmth", "Warmth", actor.needs.warmth],
    ["energy", "Energy", actor.needs.energy],
  ];
  return rows.map(([id, label, raw]) => {
    const value = Math.round(Math.max(0, Math.min(100, raw))); // rounded: sheet signature stability
    return {
      id, label, value,
      state: value <= 0 ? "critical" : value < LOW || (id === "hp" && value <= 25)
        ? "low" : "ok",
    };
  });
}

const STAT_LABELS: [keyof ActorState["stats"], string][] = [
  ["int", "Int"], ["intuition", "Intu"], ["strength", "Str"],
  ["endurance", "End"], ["dex", "Dex"], ["will", "Wil"],
];
export const statsText = (stats: ActorState["stats"]): string =>
  STAT_LABELS.map(([key, label]) => `${label} ${stats[key]}`).join(" · ");

export interface CompanionSheet {
  id: number;
  name: string;
  initial: string;
  colour: string;
  detail: string; // age · background · traits
  stats: string;
  bars: SheetBar[];
  bond: string;
  respect: string;
  grievance: string;
  mood: string;
  stance: string;
  role: string;
  traits: string[]; // chips
  why: string; // what shapes the work, shown on tapping the job line
  scout: { sites: { id: number; label: string }[]; out: boolean }; // orders: scout a known site, or call back
  doing: string;
  queue: string[];
  counter: string | null;
  reaction: string;
  dead: boolean;
  // A carrier can be whispered to (plan.md 8b); this is where the host stands.
  whisper: { x: number; y: number } | null;
  stokeFire: number | null; // a lit fire a carrier could be made to feed
}

export function companionSheetModel(state: SimState): CompanionSheet[] {
  return state.actors.slice(1)
    .filter((actor) => actor.fate !== "deserted" && !actor.dead)
    .map((actor) => ({
      id: actor.id,
      name: actor.name,
      initial: (actor.name[0] ?? "?").toUpperCase(),
      colour: actorColour(actor),
      detail: [`${actor.age}`, actor.background, ...actor.traits,
        state.newPlay && isCarrier(actor.mind.infection) ? "carries your thread" : ""]
        .filter(Boolean).join(" · "),
      stats: statsText(actor.stats),
      bars: sheetBars(actor),
      bond: `${bondLabel(actor.rel.bond)} (${Math.round(actor.rel.bond)})`,
      respect: `${respectLabel(actor.rel.respect)} (${Math.round(actor.rel.respect)})`,
      grievance: actor.rel.grievance >= 35 ? "held hard"
        : actor.rel.grievance >= 15 ? "held" : actor.rel.grievance > 0 ? "fading" : "none",
      mood: `${moodBand(actor.mood).kind} (${Math.round(actor.mood)})`,
      stance: actor.stance,
      role: ROLE_LABEL[roleFor(actor)],
      traits: [...actor.traits],
      why: roleExplain(roleFor(actor), actor.traits),
      scout: {
        sites: tripSites(state, actor).slice(0, 2)
          .map((site) => ({ id: site.id, label: `Scout ${siteDef(site.species)?.title ?? "a site"}` })),
        out: !!actor.task && (actor.task.reason.startsWith(SCOUT_REASON) ||
          actor.task.reason === RETURN_REASON || (actor.task.act === "search" && actor.task.ordered)),
      },
      doing: doingOf(actor),
      queue: actor.queue.map((job) =>
        job.kind === "rest" ? "rest"
          : job.kind === "go" ? "walk to a spot" : taskLabel(job.action)),
      counter: actor.counter ? proposalLabel(actor.counter) : null,
      reaction: actor.dead ? "" : reactionLine({
        name: actor.name, traits: actor.traits, rel: actor.rel,
        conduct: state.conduct,
        crisisKind: state.crisis?.actorId === actor.id ? state.crisis.kind : null,
        seed: state.seed, step: state.step, actorId: actor.id,
      }),
      dead: actor.dead,
      whisper: isCarrier(actor.mind.infection) && state.actors[0] && !state.actors[0].dead
        ? { x: state.actors[0].x, y: state.actors[0].y } : null,
      stokeFire: countOf(actor, "wood") >= WOOD.stoke
        ? state.entities.find((e) => (e.kind === "campfire" || e.kind === "firepit") &&
          e.fuelSteps > 0 && canStokeFuel(e.fuelSteps))?.id ?? null
        : null,
    }));
}

export interface PartySheetModel {
  conduct: string; // label
  conductLine: string;
  ration: RationPolicy;
  rationLabel: string;
  crisis: { kind: string; stage: string; name: string; text: string } | null;
  deserted: string[];
  heroMood: string;
}

export function partySheetModel(state: SimState): PartySheetModel {
  const hero = state.actors[0];
  const crisis = state.crisis && state.crisis.kind !== "cooldown"
    ? state.crisis : null;
  const crisisActor = crisis
    ? state.actors.find((a) => a.id === crisis.actorId) : undefined;
  const daysLeft = crisis
    ? Math.max(0, Math.ceil((crisis.untilStep - state.step) / STEPS_PER_DAY))
    : 0;
  return {
    conduct: conductLabel(state.conduct),
    conductLine: conductLine(state.conduct),
    ration: state.ration,
    rationLabel: RATION_LABELS[state.ration],
    crisis: crisis && crisisActor ? {
      kind: crisis.kind,
      stage: crisis.stage,
      name: crisisActor.name,
      text: crisis.stage === "done"
        ? `${crisisActor.name} stole supplies and does not deny it.`
        : `${crisisActor.name} may ${crisis.kind === "theft" ? "steal supplies" : "desert"} ` +
          `within ${daysLeft} day${daysLeft === 1 ? "" : "s"} unless this eases.`,
    } : null,
    deserted: state.actors
      .filter((a) => a.fate === "deserted" && !a.dead)
      .map((a) => a.name),
    heroMood: hero ? `${moodBand(hero.mood).kind} (${Math.round(hero.mood)})` : "",
  };
}

// ---- Candidates and newcomer ----
export interface CandidateRow {
  index: number;
  name: string;
  detail: string;
  joined: boolean;
  canInvite: boolean;
}

export function candidateModel(state: SimState): CandidateRow[] {
  if (state.step >= STEPS_PER_DAY) return [];
  const living = livingParty(state).length;
  return candidatePool(state.seed).map((candidate, index) => {
    const joined = state.actors.some(
      (a) => a.name === candidate.name && a.fate !== "deserted");
    return {
      index,
      name: candidate.name,
      detail: [`${candidate.age}`, candidate.background, ...candidate.traits,
        statsText(candidate.stats)].join(" · "),
      joined,
      canInvite: !joined && living < PARTY_CAP,
    };
  });
}

export function newcomerModel(state: SimState): { name: string; detail: string } | null {
  const n = state.newcomer;
  if (!n) return null;
  return {
    name: n.name,
    detail: [`${n.age}`, n.background, ...n.traits, statsText(n.stats),
      `bond ${bondLabel(n.rel.bond)}`].join(" · ") +
      (n.counter ? " — will camp at the edge first" : " — waiting to be invited"),
  };
}

export const partyCount = (state: SimState): number => companionsOf(state).length;
