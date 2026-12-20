// Food-source foresight in play (todo #23): the trend of the berries
// and trees near camp, read from the stocks themselves, and the job
// of a far-sighted person who sees it coming. They choose the source
// that suits them best from skills, gear, traits and background:
// bushes farther out, a fishing spot, game, a trap, or a garden.
// Candidates only; party-decide ranks them. Pure: same state, same
// job. Called from foresightJobs, so low foresight returns nothing
// and reacts at hunger as before.

import { BUILDINGS, PLANT_BERRIES, canPayBuild } from "../rules/buildings.ts";
import {
  FIT_SCORE_CAP, FOOD_COMFORT, FOOD_RADIUS, FORAGE_PER_HEAD, LOW_FORAGE_SHARE,
  SOURCES, SOURCE_SCORE, sourceFit,
} from "../rules/food-sources.ts";
import type { SourceId, SourceMind } from "../rules/food-sources.ts";
import { memoryFit } from "../rules/forage-memory.ts";
import { STOCKS, stockAvailable } from "../rules/entities.ts";
import { costMissing, itemDef } from "../rules/items.ts";
import { buildingsOf } from "./camp.ts";
import { actorSkillLevel } from "./context.ts";
import { sowsGrain } from "./grain.ts";
import { countOf } from "./inventory.ts";
import type { Job } from "./party-ai.ts";
import { campCentre, jobForAct } from "./party-ai.ts";
import { bowReady } from "./ranged.ts";
import { hasTool } from "../rules/tools.ts";
import { notThoughtOf } from "./hunch.ts";
import { gatedDef } from "../rules/hunch.ts";
import { entitiesNear } from "./spatial.ts";
import type { ActorState, SimState } from "./state.ts";
import { livingParty } from "./state.ts";

const FORAGE_KINDS = ["bush", "tree", "swamp"] as const;

// Forage left (with regrowth) and its full capacity within reach of
// the camp: the cheap local food-stock read.
export function localForage(
  state: SimState, centre: { x: number; y: number },
): { avail: number; cap: number } {
  let avail = 0;
  let cap = 0;
  for (const entity of entitiesNear(state, FORAGE_KINDS, centre.x, centre.y, FOOD_RADIUS)) {
    const stock = entity.stocks.forage;
    if (!stock) continue;
    cap += STOCKS.forage?.cap ?? 0;
    avail += stockAvailable(stock, "forage", state.step);
  }
  return { avail, cap };
}

// Portions of food carried across the living party.
export function partyFoodPortions(state: SimState): number {
  return livingParty(state).reduce((n, a) =>
    n + Object.keys(a.inv).reduce((m, k) => m + (itemDef(k)?.eat ? countOf(a, k) : 0), 0), 0);
}

// Local forage thin and the packs not full of food: time to think
// of another source.
export function foodRunningLow(
  state: SimState, centre: { x: number; y: number }, partySize: number,
): boolean {
  const { avail, cap } = localForage(state, centre);
  const thin = cap === 0 || avail < cap * LOW_FORAGE_SHARE || avail < partySize * FORAGE_PER_HEAD;
  return thin && partyFoodPortions(state) < partySize * FOOD_COMFORT;
}

export function sourceMind(actor: ActorState, foresight: number): SourceMind {
  return {
    foraging: actorSkillLevel(actor, "foraging"),
    fishing: actorSkillLevel(actor, "fishing"),
    hunting: actorSkillLevel(actor, "hunting"),
    building: actorSkillLevel(actor, "building"),
    crafting: actorSkillLevel(actor, "crafting"),
    foresight,
    bow: bowReady(actor),
    rod: hasTool(actor.tools, "rod"),
    cautious: actor.traits.includes("cautious"),
    reckless: actor.traits.includes("reckless"),
    background: actor.background,
  };
}

// The job that opens one source, or null when it cannot be started
// here and now (no water, no gear, no plot, nothing to plant).
function sourceJob(
  state: SimState, actor: ActorState, id: SourceId, score: number, why: string,
): Job | null {
  switch (id) {
    case "farther":
      return jobForAct(state, actor, "forage", score, `${why}: foraging farther out`);
    case "fish":
      return jobForAct(state, actor, "fish", score, `${why}: fishing instead`);
    case "hunt":
      return jobForAct(state, actor, "hunt", score, `${why}: hunting instead`);
    case "trap": {
      const kind = countOf(actor, "snare") > 0 ? "snare"
        : countOf(actor, "fishtrap") > 0 ? "fishtrap" : null;
      if (kind) return jobForAct(state, actor, "settrap", score, `${why}: setting a ${kind}`, { item: kind });
      const make = itemDef("snare")?.make;
      if (make && !costMissing(actor.inv, make).length) {
        return jobForAct(state, actor, "make", score - 2, `${why}: making a snare`, { item: "snare" });
      }
      return null;
    }
    case "garden": {
      const plots = buildingsOf(state, "garden");
      const ripe = plots.find((p) => p.plantedStep >= 0 && state.step >= p.doneStep);
      if (ripe) return jobForAct(state, actor, "harvest", score, `${why}: the garden is ripe`, { target: ripe.id });
      const bare = plots.find((p) => p.plantedStep < 0);
      if (bare && (countOf(actor, "berries") >= PLANT_BERRIES || sowsGrain(state, actor))) {
        return jobForAct(state, actor, "plant", score, `${why}: planting the garden`, { target: bare.id });
      }
      if (!plots.length && canPayBuild(actor.inv, BUILDINGS.garden?.make ?? {})) {
        return jobForAct(state, actor, "garden", score, `${why}: a garden plot for the lean days`);
      }
      return null;
    }
  }
}

// The one new source this person turns to, as a job; empty when
// food is not running low or nothing can be started.
export function foodSourceJobs(
  state: SimState, actor: ActorState, partySize: number, foresight: number,
): Job[] {
  if (!foodRunningLow(state, campCentre(state, actor), partySize)) return [];
  const mind = sourceMind(actor, foresight);
  const why = "food is running low near camp";
  const edge = (foresight - 3.5) * 2;
  let best: { job: Job; fit: number } | null = null;
  for (const id of SOURCES) {
    const fit = sourceFit(id, mind) + memoryFit(actor.mind.forage.memory, id, state.step);
    if (best && fit <= best.fit) continue;
    const score = SOURCE_SCORE + edge + Math.min(fit, FIT_SCORE_CAP) / 3;
    const job = sourceJob(state, actor, id, score, why);
    if (job) best = { job, fit };
  }
  return best ? [best.job] : [];
}

// The source that suits him best, ignoring whether it can be started
// right now: where his mind goes when he thinks about the food. What
// worked before, or let him down, tips the balance.
export function leaningSource(actor: ActorState, foresight: number, step: number): SourceId {
  const mind = sourceMind(actor, foresight);
  const fit = (id: SourceId): number => sourceFit(id, mind) + memoryFit(actor.mind.forage.memory, id, step);
  let best: SourceId = "farther";
  for (const id of SOURCES) {
    if (fit(id) > fit(best)) best = id;
  }
  return best;
}

// The tool that would serve this source that he cannot yet think how to
// make (a host in a real game only), or null. Hunting works bare-handed
// but a spear or bow does it far better.
export function missingIdea(state: SimState, actor: ActorState, id: SourceId): string | null {
  if (id !== "hunt" || hasTool(actor.tools, "spear") || bowReady(actor)) return null;
  for (const recipe of ["spear", "bow"]) {
    if (notThoughtOf(state, actor, recipe)) return gatedDef(recipe)?.label ?? recipe;
  }
  return null;
}
