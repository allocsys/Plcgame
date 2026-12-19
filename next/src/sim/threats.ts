// Threat reactions (FLOW-5): a storm, a predator near the camp, a hurt
// companion or the coming winter reorganise the free hands' work.
// threatPass tilts the ranked candidate list (pull gatherers back, guard
// the fire, fetch herbs, lay in stock); threatNotes says when a threat
// starts; tendDone hands a fetched remedy over. No saved state, no RNG:
// same state, same list. Needs and orders pass untouched.

import { skillLevelFromXp } from "../rules/actions.ts";
import { BUILDINGS, canPayBuild } from "../rules/buildings.ts";
import { CAMP_RANGE, HELP_RANGE, HERO_LEASH } from "../rules/companions.ts";
import { FIRE_LOW, WOOD } from "../rules/fire.ts";
import { itemDef } from "../rules/items.ts";
import { ticksToSteps } from "../rules/time-scale.ts";
import {
  BRING_REASON, PREDATOR_CAMP_RANGE, PREDATOR_NOTE, PULLED_ACTS, STORM_NOTE,
  STORM_WOOD_PER_HEAD, THREAT_SCORE, bestFighter, bestHealer, foodWanted,
  stormAt, stormWarningStarts, woodWanted,
} from "../rules/threats.ts";
import { seasonAtStep } from "../rules/weather.ts";
import { buildingsOf } from "./camp.ts";
import type { SimEvent } from "./events.ts";
import { addItem, countOf, removeItem } from "./inventory.ts";
import type { Job, TargetOpts } from "./party-ai.ts";
import { campCentre, dist, jobForAct, nearestLitFire } from "./party-ai.ts";
import { URGENT, levelsOf, roleFor } from "./role-bias.ts";
import type { ActorState, EntityState, SimState } from "./state.ts";
import { livingParty } from "./state.ts";

const hurt = (a: ActorState): boolean => a.injury > 0 || a.illness > 0;
const hasRemedy = (a: ActorState): boolean => countOf(a, "herbs") > 0 || countOf(a, "medicine") > 0;
const woodOf = (state: SimState): number =>
  livingParty(state).reduce((n, a) => n + countOf(a, "wood"), 0);
const foodOf = (state: SimState): number =>
  livingParty(state).reduce((n, a) => n + Object.keys(a.inv).reduce(
    (m, k) => m + (itemDef(k)?.eat ? countOf(a, k) : 0), 0), 0);

// A hunter closing on the camp (not one already driven off).
function predatorNear(state: SimState, centre: { x: number; y: number }): EntityState | null {
  return state.entities.find((e) => e.kind === "predator" && e.animalMode !== "flee" &&
    dist(e, centre) <= PREDATOR_CAMP_RANGE) ?? null;
}

// Free hands: Work-stance companions and the hero on his own.
const freeHands = (state: SimState, actor: ActorState, isHero: boolean): ActorState[] =>
  livingParty(state).filter((p) => p.id === actor.id ? true : !isHero && p.kind === "companion" && p.stance === "work")
    .concat(isHero ? livingParty(state).filter((p) => p.id !== actor.id && p.kind === "companion" && p.stance === "work") : []);

function guardJobs(
  state: SimState, actor: ActorState, pool: ActorState[], fire: EntityState | null, wood: number,
): Job[] {
  const out: Job[] = [];
  const add = (job: Job | null): void => { if (job) out.push(job); };
  if (!fire) {
    if (countOf(actor, "wood") >= WOOD.fire) {
      add(jobForAct(state, actor, "fire", THREAT_SCORE.fire, "a predator near: a fire keeps it off"));
    } else if (wood > 0) {
      add(jobForAct(state, actor, "chop", THREAT_SCORE.fire - 1, "a predator near: firewood for a fire",
        { near: campCentre(state, actor), range: 10 }));
    }
    return out;
  }
  const fighter = bestFighter(pool.map((p) => ({
    id: p.id, fightLevel: skillLevelFromXp(p.skillXp.fighting),
    spear: (p.tools.spear ?? 0) > 0 || countOf(p, "spear") > 0,
    bow: (p.tools.bow ?? 0) > 0 && countOf(p, "arrows") > 0, injury: p.injury,
  }))) === actor.id;
  if (fire.fuelSteps <= ticksToSteps(FIRE_LOW) && countOf(actor, "wood") >= WOOD.stoke) {
    add(jobForAct(state, actor, "stoke", THREAT_SCORE.stoke + 3, "a predator near: stoking the fire"));
  }
  if (dist(actor, fire) > 2.5) {
    out.push({ act: "goto", score: THREAT_SCORE.home,
      reason: fighter ? "a predator near: taking the fire's edge" : "a predator near: to the fire",
      x: fire.x, y: fire.y });
    return out;
  }
  if (fighter) {
    if (!countOf(actor, "spear") && !actor.tools.spear && countOf(actor, "wood") >= WOOD.spear) {
      add(jobForAct(state, actor, "make", THREAT_SCORE.spear, "a spear before it comes", { item: "spear" }));
    }
    out.push({ act: "wait", score: THREAT_SCORE.guard, reason: "guarding the camp from the predator" });
  } else {
    out.push({ act: "wait", score: THREAT_SCORE.sit, reason: "keeping to the fire" });
  }
  return out;
}

function stormJobs(
  state: SimState, actor: ActorState, now: boolean, fire: EntityState | null, heads: number,
): Job[] {
  const out: Job[] = [];
  const add = (job: Job | null): void => { if (job) out.push(job); };
  const centre = campCentre(state, actor);
  const roof = buildingsOf(state, "shelter").filter((s) => dist(s, centre) <= CAMP_RANGE)
    .sort((a, b) => dist(a, centre) - dist(b, centre) || a.id - b.id)[0];
  if (!roof) {
    if (!canPayBuild(actor.inv, BUILDINGS.shelter?.make ?? {})) {
      add(jobForAct(state, actor, "chop", THREAT_SCORE.roofWood, "storm coming: wood for a roof",
        { near: centre, range: 10 }));
    } else if (dist(actor, centre) <= CAMP_RANGE) {
      const built = jobForAct(state, actor, "shelter", THREAT_SCORE.roof, "storm coming: raising a roof");
      if (built) add(built.act === "shelter" ? { ...built, claim: "goal:shelter" } : built);
    } else {
      out.push({ act: "goto", score: THREAT_SCORE.roof, reason: "storm coming: back to camp to build",
        x: centre.x, y: centre.y, claim: "goal:shelter" });
    }
  } else if (heads > roof.cap) {
    add(jobForAct(state, actor, "expand", THREAT_SCORE.expand, "storm coming: widening the roof",
      { target: roof.id }));
  }
  if (fire) {
    const low = fire.fuelSteps <= ticksToSteps(FIRE_LOW) * 2 + dist(actor, fire) * 12;
    if (low && countOf(actor, "wood") >= WOOD.stoke) {
      add(jobForAct(state, actor, "stoke", THREAT_SCORE.stoke, "storm: stoking the fire"));
    } else if (woodOf(state) < heads * STORM_WOOD_PER_HEAD) {
      add(jobForAct(state, actor, "chop", THREAT_SCORE.firewood, "storm coming: firewood for the fire",
        { near: centre, range: 10 }));
    }
  }
  if (now && dist(actor, centre) > CAMP_RANGE) {
    out.push({ act: "goto", score: THREAT_SCORE.pullBack, reason: "storm: back to camp", x: centre.x, y: centre.y });
  }
  return out;
}

// The best healer among the healthy fetches herbs (marsh first, like the
// hero does), then carries them to whoever is hurt and has none.
function healJobs(state: SimState, actor: ActorState, pool: ActorState[], leash: TargetOpts): Job[] {
  const patients = livingParty(state).filter((p) => p.id !== actor.id && hurt(p) && !hasRemedy(p))
    .sort((a, b) => Math.max(b.injury, b.illness) - Math.max(a.injury, a.illness) || a.id - b.id);
  const patient = patients[0];
  if (!patient || hurt(actor)) return [];
  const healers = pool.filter((p) => !hurt(p) && !patients.some((q) => q.id === p.id));
  if (bestHealer(healers.map((p) => ({
    id: p.id, medicine: levelsOf(p).medicine ?? 0, foraging: levelsOf(p).foraging ?? 0, role: roleFor(p),
  }))) !== actor.id) return [];
  if (hasRemedy(actor)) {
    const reason = `${BRING_REASON} ${patient.name}`;
    return dist(actor, patient) > HELP_RANGE
      ? [{ act: "goto", score: THREAT_SCORE.bring, reason, x: patient.x, y: patient.y }]
      : [{ act: "wait", score: THREAT_SCORE.bring, reason }];
  }
  const why = `looking for herbs for ${patient.name}`;
  const out: Job[] = [];
  const add = (job: Job | null): void => { if (job) out.push(job); };
  add(jobForAct(state, actor, "forage", THREAT_SCORE.herbsMarsh, why, { ...leash, kinds: ["swamp"] }));
  add(jobForAct(state, actor, "forage", THREAT_SCORE.herbsForest, why, { ...leash, kinds: ["tree"] }));
  return out;
}

export function threatPass(state: SimState, actor: ActorState, jobs: Job[], isHero: boolean): Job[] {
  if (!isHero && actor.stance !== "work") return jobs;
  const centre = campCentre(state, actor);
  const predator = predatorNear(state, centre);
  const storm = stormAt(state.seed, state.step);
  const season = seasonAtStep(state.step);
  const heads = livingParty(state).length;
  const leash: TargetOpts = isHero ? { near: centre, range: HERO_LEASH } : {};
  const calm = !predator && storm !== "now";
  // Danger: gatherers and far searches wait, only needs and orders go on.
  const kept = calm ? jobs : jobs.filter((j) => j.ordered || j.score >= URGENT || !PULLED_ACTS.includes(j.act));
  const pool = freeHands(state, actor, isHero);
  const fire = nearestLitFire(state, actor);
  const extra: Job[] = [...healJobs(state, actor, pool, leash)];
  if (predator) extra.push(...guardJobs(state, actor, pool, fire, countOf(actor, "wood")));
  else if (storm) extra.push(...stormJobs(state, actor, storm === "now", fire, heads));
  else if (woodOf(state) < woodWanted(season, heads) || foodOf(state) < foodWanted(season, heads)) {
    // Autumn and winter: lay in more than the year-round comfortable stock.
    if (woodWanted(season, heads) > woodWanted("spring", heads)) {
      if (foodOf(state) < foodWanted(season, heads)) {
        const food = jobForAct(state, actor, "forage", THREAT_SCORE.winter, "laying in food for winter", leash);
        if (food) extra.push(food);
      }
      if (woodOf(state) < woodWanted(season, heads)) {
        const logs = jobForAct(state, actor, "chop", THREAT_SCORE.winter - 1, "laying in wood for winter", leash);
        if (logs) extra.push(logs);
      }
    }
  }
  return extra.length ? [...kept, ...extra] : kept;
}

// One camp line the step a threat starts: the storm warning window opens,
// or a hunter turns on the camp.
export function threatNotes(state: SimState, events: SimEvent[]): void {
  if (livingParty(state).length === 0) return;
  if (stormWarningStarts(state.seed, state.step)) events.push({ type: "note", actor: null, text: STORM_NOTE });
  const hunter = state.entities.find((e) => e.kind === "predator");
  if (hunter && hunter.animalMode === "chase" && hunter.modeSteps === 1 && livingParty(state).length > 1) {
    events.push({ type: "note", actor: null, text: PREDATOR_NOTE });
  }
}

// The healer arrived with the remedy (or waited beside the patient):
// hand one over so the patient's own "treat" job can use it.
export function tendDone(
  state: SimState, actor: ActorState, task: { reason: string }, events: SimEvent[],
): void {
  if (!task.reason.startsWith(BRING_REASON)) return;
  const patient = livingParty(state).find((p) => task.reason === `${BRING_REASON} ${p.name}`);
  if (!patient || patient.id === actor.id || dist(actor, patient) > HELP_RANGE + 1) return;
  const remedy = countOf(actor, "medicine") > 0 ? "medicine" : countOf(actor, "herbs") > 0 ? "herbs" : null;
  if (!remedy || !removeItem(actor, remedy, 1, events, false)) return;
  addItem(state, patient, remedy, 1, events);
  events.push({ type: "note", actor: actor.id, text: `${actor.name} hands ${patient.name} ${remedy} for the hurt.` });
}
