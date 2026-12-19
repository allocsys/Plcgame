// Scouting trips (FLOW-4): a fit companion on free hands goes out to a
// known wreck or cave that still has something in it, searches, walks
// home and tells the story. The outcome (a find, news of another place,
// or a mishap) is drawn at home from a day-seeded stream, so it is the
// same for a seed and needs no saved state. A hurt scout is handed herbs
// by whoever at camp tends best. Candidates and hooks only.

import { stockSpent } from "../rules/entities.ts";
import { siteDef } from "../rules/sites.ts";
import { CAMP_RANGE } from "../rules/companions.ts";
import { phaseAt } from "../rules/rhythm.ts";
import {
  FINDS, MOOD_CAMP, MOOD_SCOUT, RETURN_REASON, SCOUT_KINDS, SCOUT_REASON, SCOUT_SCORE,
  backBeforeDusk, fitToScout, mishapChance, outcomeFor, scoutBias, storyLine,
} from "../rules/scouting.ts";
import { clamp } from "../rules/bonds.ts";
import { dayAtStep } from "../rules/time-scale.ts";
import { daylightAtStep, seeded } from "../rules/weather.ts";
import type { SimEvent } from "./events.ts";
import { addItem, countOf, removeItem } from "./inventory.ts";
import type { Job } from "./party-ai.ts";
import { assignJob, campCentre, dist, jobForAct } from "./party-ai.ts";
import { roleFor, levelsOf } from "./role-bias.ts";
import { siteEntities } from "./sites.ts";
import type { ActorState, EntityState, SimState } from "./state.ts";
import { findEntity, livingParty } from "./state.ts";

// A known site that still has something in it.
export function worthATrip(state: SimState, site: EntityState): boolean {
  if (!site.seen || !site.species || !SCOUT_KINDS.includes(site.species)) return false;
  if (site.species === "wreck") return !site.looted;
  const stock = site.stocks.gather;
  return !stock || !stockSpent(stock, "gather", state.step);
}
export function tripSites(state: SimState, from: { x: number; y: number }): EntityState[] {
  return siteEntities(state).filter((s) => worthATrip(state, s))
    .sort((a, b) => dist(from, a) - dist(from, b) || a.id - b.id);
}

const onTrip = (actor: ActorState): boolean =>
  !!actor.task && (actor.task.reason.startsWith(SCOUT_REASON) || actor.task.reason === RETURN_REASON);

export function scoutJobs(state: SimState, actor: ActorState): Job[] {
  if (actor.stance !== "work" || actor.asleep || actor.kind !== "companion") return [];
  const phase = phaseAt(state.step);
  if (phase !== "dawn" && phase !== "work" && phase !== "midday") return [];
  if (!fitToScout({
    daylight: daylightAtStep(state.step), hunger: actor.needs.hunger, thirst: actor.needs.thirst,
    energy: actor.needs.energy, hurt: actor.injury > 0 || actor.illness > 0,
  })) return [];
  if (livingParty(state).some((other) => other.id !== actor.id && onTrip(other))) return [];
  const site = tripSites(state, actor)[0];
  if (!site || !backBeforeDusk(state.step, dist(actor, site), actor.speed)) return [];
  const title = siteDef(site.species)?.title ?? "a site";
  const job = jobForAct(state, actor, "search", SCOUT_SCORE + scoutBias(actor.traits),
    `${SCOUT_REASON} ${title}`, { target: site.id });
  return job ? [job] : [];
}

const FAIL_STEPS = 60;
// The search is done: head home to tell it (false: nothing to do, carry on).
// Home again: draw the outcome and tell the story.
export function scoutDone(
  state: SimState, actor: ActorState,
  task: { act: string; reason: string; target: number | null; atStep: number; phase: string },
  events: SimEvent[],
): boolean {
  const centre = campCentre(state, actor);
  if (task.act === "search" && task.phase === "work" && state.step - task.atStep >= FAIL_STEPS &&
      !actor.queue.length) {
    const site = task.target !== null ? findEntity(state, task.target) : undefined;
    if (site?.kind !== "site" || !site.species || !SCOUT_KINDS.includes(site.species)) return false;
    if (dist(actor, centre) <= CAMP_RANGE) return false;
    return assignJob(state, actor,
      { act: "goto", score: 84, reason: RETURN_REASON, target: site.id, x: centre.x, y: centre.y }, events);
  }
  if (task.act === "goto" && task.reason === RETURN_REASON && dist(actor, centre) <= CAMP_RANGE) {
    const site = task.target !== null ? findEntity(state, task.target) : undefined;
    if (site) tellStory(state, actor, site, centre, events);
  }
  return false;
}

function tellStory(
  state: SimState, actor: ActorState, site: EntityState,
  centre: { x: number; y: number }, events: SimEvent[],
): void {
  const rng = seeded(state.seed * 104729 + dayAtStep(state.step) * 131 + actor.id * 7 + site.id);
  const unseen = siteEntities(state).find((s) => !s.seen);
  const outcome = outcomeFor(rng(), mishapChance(actor.traits, countOf(actor, "spear") > 0 || !!actor.tools.spear),
    !!unseen);
  const place = siteDef(site.species)?.title ?? "a site";
  let detail = "";
  if (outcome === "find") {
    const got: string[] = [];
    for (const [item, n] of FINDS[site.species ?? ""] ?? []) {
      const added = addItem(state, actor, item, n, events);
      if (added) got.push(`${added} ${item}`);
    }
    detail = got.length ? got.join(" and ") : "nothing more to carry";
  } else if (outcome === "news" && unseen) {
    unseen.seen = true;
    detail = siteDef(unseen.species)?.title ?? "another place";
  } else if (outcome === "mishap") {
    actor.injury = Math.min(3, actor.injury + 1);
  }
  events.push({ type: "note", actor: actor.id, text: storyLine(actor.name, place, outcome, detail) });
  for (const p of livingParty(state)) {
    const delta = p.id === actor.id ? MOOD_SCOUT[outcome]
      : dist(p, centre) <= CAMP_RANGE ? MOOD_CAMP[outcome] : 0;
    if (delta) p.mood = clamp(p.mood + delta, 0, 100);
  }
  if (outcome === "mishap") treatScout(state, actor, centre, events);
}

// The best healer at camp with a remedy hands it over; the scout treats himself.
function treatScout(state: SimState, scout: ActorState, centre: { x: number; y: number }, events: SimEvent[]): void {
  if (countOf(scout, "herbs") > 0 || countOf(scout, "medicine") > 0) return;
  const healers = livingParty(state)
    .filter((p) => p.id !== scout.id && dist(p, centre) <= CAMP_RANGE &&
      (countOf(p, "medicine") > 0 || countOf(p, "herbs") > 0))
    .sort((a, b) => (levelsOf(b).medicine ?? 0) - (levelsOf(a).medicine ?? 0) ||
      Number(roleFor(b) === "medic") - Number(roleFor(a) === "medic") || a.id - b.id);
  const healer = healers[0];
  if (!healer) return;
  const remedy = countOf(healer, "medicine") > 0 ? "medicine" : "herbs";
  if (!removeItem(healer, remedy, 1, events, false)) return;
  addItem(state, scout, remedy, 1, events);
  events.push({ type: "note", actor: healer.id, text: `${healer.name} hands ${scout.name} ${remedy} for the wound.` });
}
