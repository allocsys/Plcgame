// Companion decision loop and delegation (plan.md Slice 4, S4-T2):
// ranked candidate jobs per stance (old planning/party.js
// candidatesFor, simplified to the acts and entities that exist),
// urgent needs first between jobs, the work queue, and the hero's
// delegation orders (old actors/delegate.js shareOutJobs ranking).
// Job building, claims and assignment live in sim/party-ai.ts.

import { actionDef, skillLevelFromXp } from "../rules/actions.ts";
import {
  DECISION_INTERVAL_STEPS, FOLLOW_SLACK, HELP_RANGE, LENDING, QUEUE_MAX, TOGETHER_ACTS,
} from "../rules/companions.ts";
import type { Stance } from "../rules/companions.ts";
import { FIRE_LOW, WOOD } from "../rules/fire.ts";
import { itemDef, waterCap } from "../rules/items.ts";
import { ticksToSteps } from "../rules/time-scale.ts";
import { daylightAtStep } from "../rules/weather.ts";
import { interruptAction } from "./actions.ts";
import { nearLitFire } from "./context.ts";
import type { SimEvent } from "./events.ts";
import { countOf, rawCount } from "./inventory.ts";
import { clearMovement } from "./movement.ts";
import type { Job } from "./party-ai.ts";
import {
  assignJob, engaged, campCentre, dist, jobForAct, nearestLitFire, readyFood,
  targetFor, taskLabel, worstNeed,
} from "./party-ai.ts";
import type { ActorState, QueuedJob, SimState } from "./state.ts";
import { companionsOf, heroOf, livingParty } from "./state.ts";

// An ordered or queued job's score: routine work sits below it,
// urgent needs above it (old candidatesFor order score 92).
export const ORDER_SCORE = 92;

const skillOf = (actor: ActorState, act: string): number => {
  const skill = actionDef(act)?.skill;
  return skill ? skillLevelFromXp(actor.skillXp[skill]) : 0;
};
const partyCount = (state: SimState, item: string): number =>
  livingParty(state).reduce((n, a) => n + countOf(a, item), 0);
const partyFood = (state: SimState): number =>
  livingParty(state).reduce(
    (n, a) => n + Object.keys(a.inv).reduce(
      (m, k) => m + (itemDef(k)?.eat ? countOf(a, k) : 0), 0), 0);

// Ranked candidate jobs for one companion. Pure reading of state.
function candidates(state: SimState, actor: ActorState): Job[] {
  const hero = heroOf(state);
  const party = livingParty(state);
  const out: Job[] = [];
  const add = (job: Job | null): void => { if (job) out.push(job); };
  const job = (act: string, score: number, reason: string, opts = {}): void =>
    add(jobForAct(state, actor, act, score, reason, opts));
  const needs = actor.needs;
  const night = daylightAtStep(state.step) < 0.35;
  const fire = nearestLitFire(state, actor);
  const fireLow = fire !== null && fire.fuelSteps <= ticksToSteps(FIRE_LOW) + dist(actor, fire) * 12;

  const foodJob = (score: number, reason: string, opts = {}): void => {
    const acts: [string, number][] = [
      ["forage", skillOf(actor, "forage") * 4],
      ["fish", skillOf(actor, "fish") * 4],
      ["hunt", skillOf(actor, "hunt") * 4 - (night ? 14 : 0) - (actor.injury || needs.energy < 35 ? 30 : 0)],
    ];
    for (const [act, bonus] of acts.sort((a, b) => b[1] - a[1])) job(act, score + bonus, reason, opts);
  };
  const fireJob = (score: number, reason: string): void => {
    if (countOf(actor, "wood") >= WOOD.fire) job("fire", score, reason);
    else job("chop", score - 6, "firewood for the camp fire");
  };

  // Urgent personal needs interrupt any stance between jobs.
  if (needs.thirst < 50) job("drink", 120 - needs.thirst, "thirsty");
  if (needs.hunger < 50) {
    if (readyFood(actor)) job("eat", 118 - needs.hunger, "hungry");
    else if (rawCount(actor) > 0 && nearLitFire(state, actor.x, actor.y)) {
      job("cook", 112 - needs.hunger, "hungry, food is raw");
    } else foodJob(110 - needs.hunger, "hungry");
  }
  if ((actor.injury > 0 || actor.illness > 0) && (countOf(actor, "herbs") > 0 || countOf(actor, "medicine") > 0)) {
    job("treat", 105 + Math.max(actor.injury, actor.illness) * 8, "hurt");
  }
  if (needs.energy < 32) add({ act: "sleep", score: 112 - needs.energy, reason: "worn out" });
  if (needs.warmth < 42 && !nearLitFire(state, actor.x, actor.y)) {
    if (fire && dist(actor, fire) <= 8) {
      add({ act: "goto", score: 104 - needs.warmth, reason: "cold, the camp fire is near", x: fire.x, y: fire.y });
    } else fireJob(104 - needs.warmth, "cold");
  }

  if (actor.stance === "follow" && hero && !hero.dead) {
    const heroMoving = hero.order?.kind === "moveTo" ||
      (hero.order?.kind === "interact" && !hero.action);
    const follow = (): void => add({
      act: "goto", score: 84, reason: `following ${hero.name}`, x: hero.x, y: hero.y,
    });
    if (dist(actor, hero) > (heroMoving ? FOLLOW_SLACK : HELP_RANGE)) follow();
    else {
      const heroAct = hero.action?.actionId;
      const nearHero = { near: hero, range: HELP_RANGE };
      if (heroAct && ["fish", "hunt", "forage", "chop", "gather", "dig"].includes(heroAct)) {
        // Lending a hand: the same work, on their own spot nearby;
        // the hero's own target when there is no other spot.
        const own = jobForAct(state, actor, heroAct, 70, LENDING, nearHero);
        if (own) add(own);
        else if (hero.action?.targetId !== null && hero.action?.targetId !== undefined) {
          job(heroAct, 70, LENDING, { target: hero.action.targetId, together: true });
        }
      } else if (heroAct === "fire" || heroAct === "stoke" || heroAct === "shelter") {
        job("chop", 68, LENDING, nearHero);
      } else if (hero.asleep || needs.energy < 45) {
        add({ act: "sleep", score: 60, reason: `resting beside ${hero.name}` });
      } else if (!heroMoving) {
        // Odd jobs close by, only what the party is short of.
        if (rawCount(actor) > 0 && nearLitFire(state, actor.x, actor.y)) job("cook", 62, LENDING, nearHero);
        if (waterCap(actor.inv) > actor.water.clean + actor.water.dirty) job("fill", 58, LENDING, nearHero);
        if (partyFood(state) < party.length * 2) job("forage", 56, LENDING, nearHero);
        if (partyCount(state, "wood") < party.length * 4) job("chop", 54, LENDING, nearHero);
        if (dist(actor, hero) > FOLLOW_SLACK) follow();
      }
      add({ act: "wait", score: 30, reason: `with ${hero.name}` });
    }
  } else if (actor.stance === "guard") {
    const centre = campCentre(state, actor);
    if (dist(actor, centre) > 3) {
      add({ act: "goto", score: 86, reason: "back to camp", x: centre.x, y: centre.y });
    }
    if (fire && fireLow) {
      if (countOf(actor, "wood") >= WOOD.stoke) job("stoke", 90, "the fire is burning low");
      else job("chop", 82, "firewood for the camp fire", { near: centre, range: 8 });
    } else if (!fire && (night || needs.warmth < 55)) {
      fireJob(88, night ? "dark, camp needs a fire" : "night coming, camp needs a fire");
    }
    if (actor.injury > 0 || actor.illness > 0 || needs.energy < 68) {
      add({ act: "sleep", score: 74, reason: "resting and healing at camp" });
    }
    if (readyFood(actor) && needs.hunger < 65) job("eat", 72, "hungry");
    if (needs.thirst < 65) job("drink", 72, "thirsty");
    add({ act: "wait", score: 40, reason: "keeping camp" });
  } else {
    // Work: party jobs on their own.
    if (fire && fireLow) {
      if (countOf(actor, "wood") >= WOOD.stoke) job("stoke", 86, "the fire is burning low");
      else job("chop", 80, "firewood for the camp fire");
    }
    if (!fire && night) fireJob(84, "night coming, camp needs a fire");
    if (partyFood(state) < party.length * 2) foodJob(74, "the party is short of food");
    if (partyCount(state, "wood") < party.length * 4) {
      job("chop", 70 + skillOf(actor, "chop") * 3, "the party is short of wood");
    }
    if (waterCap(actor.inv) > actor.water.clean + actor.water.dirty) job("fill", 62, "containers are not full");
    else if (needs.thirst < 70) job("drink", 64, "thirsty");
    if (readyFood(actor) && needs.hunger < 68) job("eat", 66, "hungry");
    if (rawCount(actor) >= 2 && nearLitFire(state, actor.x, actor.y)) job("cook", 64, "raw food to cook");
    if (partyCount(state, "stones") < 4) job("gather", 53 + skillOf(actor, "gather") * 3, "stones for the camp");
    if (!countOf(actor, "spear") && !actor.tools.spear && countOf(actor, "wood") >= WOOD.spear) {
      job("make", 56, "no spear in hand", { item: "spear" });
    }
    if (!waterCap(actor.inv) && countOf(actor, "bamboo") >= 1 && countOf(actor, "leaves") >= 1) {
      job("make", 54, "nothing to carry water in", { item: "flask" });
    }
    if (night && fire && needs.energy < 72) {
      add({ act: "sleep", score: 58, reason: "night, resting by the fire" });
    }
    foodJob(36, "keeping the party fed");
    job("chop", 34 + skillOf(actor, "chop") * 3, "keeping the wood pile up");
    add({ act: "wait", score: 10, reason: "nothing pressing" });
  }

  // One candidate per claim (the best-scoring), ranked.
  const byClaim = new Map<string, Job>();
  for (const candidate of out) {
    const key = candidate.claim ?? `${candidate.act}:${candidate.item ?? ""}`;
    const held = byClaim.get(key);
    if (!held || candidate.score > held.score) byClaim.set(key, candidate);
  }
  return [...byClaim.values()].sort((a, b) => b.score - a.score || a.act.localeCompare(b.act));
}

function queuedJob(state: SimState, actor: ActorState, entry: QueuedJob): Job | null {
  if (entry.kind === "rest") return { act: "sleep", score: ORDER_SCORE, reason: "resting as asked", ordered: true };
  if (entry.kind === "go") {
    return { act: "goto", score: ORDER_SCORE, reason: "as you asked", x: entry.x, y: entry.y, ordered: true };
  }
  return jobForAct(state, actor, entry.action, ORDER_SCORE, "as you asked",
    { target: entry.target, ordered: true });
}

// Decide an idle companion's next job. Urgent needs (above
// ORDER_SCORE) go before the queue; the queue waits, unharmed.
// An infeasible queued job is dropped with a note, the next tried.
const FAIL_BACKOFF_STEPS = 600;
const jobKey = (act: string, target: number | null | undefined): string =>
  `${act}:${target ?? ""}`;

function decide(state: SimState, actor: ActorState, events: SimEvent[]): void {
  const ranked = candidates(state, actor).filter((candidate) =>
    candidate.act === "wait" ||
    jobKey(candidate.act, candidate.target) !== actor.lastFailKey ||
    state.step - actor.lastFailStep >= FAIL_BACKOFF_STEPS);
  let queued: Job | null = null;
  while (actor.queue.length) {
    const entry = actor.queue[0] as QueuedJob;
    queued = queuedJob(state, actor, entry);
    if (queued) break;
    actor.queue.shift();
    events.push({ type: "note", actor: actor.id,
      text: `${actor.name} can't do that here — skipping to the next job.` });
  }
  const best = ranked[0];
  if (queued && (!best || best.score <= ORDER_SCORE)) {
    actor.queue.shift();
    if (assignJob(state, actor, queued, events)) return;
    events.push({ type: "note", actor: actor.id,
      text: `${actor.name} can't get to that — dropping that job.` });
  }
  for (const candidate of ranked) {
    if (assignJob(state, actor, candidate, events)) return;
  }
  assignJob(state, actor, { act: "wait", score: 0, reason: "nothing pressing" }, events);
}

// The per-step companion update, before movement/actions advance:
// finished tasks clear and re-decide at once (urgent needs and
// queued jobs between jobs), engaged companions are left alone -- a
// task under way is not interrupted -- except followers, who drop
// a lending job to keep up when the hero moves off.
export function updateCompanions(state: SimState, events: SimEvent[]): void {
  const hero = heroOf(state);
  for (const actor of companionsOf(state)) {
    if (actor.asleep) continue;
    if (engaged(actor)) {
      const task = actor.task;
      if (!task) continue;
      const heroMoving = hero !== undefined && !hero.dead &&
        (hero.order?.kind === "moveTo" || (hero.order?.kind === "interact" && !hero.action));
      if (task.reason === LENDING && !task.ordered && heroMoving && hero && dist(actor, hero) > HELP_RANGE) {
        interruptAction(actor, "newOrder", events);
        actor.order = null;
        actor.task = null;
        clearMovement(actor);
        decide(state, actor, events);
        continue;
      }
      if (task.act === "goto" && task.reason.startsWith("following") && hero &&
          state.step >= actor.decideStep) {
        if (dist(actor, hero) <= FOLLOW_SLACK) {
          actor.order = null;
          actor.task = null;
          clearMovement(actor);
          decide(state, actor, events);
        } else if (task.x === null || Math.hypot(task.x - hero.x, (task.y ?? 0) - hero.y) > 1.5) {
          assignJob(state, actor,
            { act: "goto", score: 84, reason: `following ${hero.name}`, x: hero.x, y: hero.y }, events);
        } else {
          actor.decideStep = state.step + DECISION_INTERVAL_STEPS;
        }
      }
      continue;
    }
    // Idle: a finished task clears; a travel phase starts its act.
    const task = actor.task;
    if (task) {
      if (task.act === "wait" && state.step < actor.decideStep) continue;
      actor.task = null;
      // A job that ended almost at once failed (no path, refused):
      // remember it so autonomy takes the next job instead.
      if (task.act !== "wait" && task.act !== "sleep" && task.act !== "goto" &&
          state.step - task.atStep < 60) {
        actor.lastFailKey = jobKey(task.act, task.target);
        actor.lastFailStep = state.step;
      }
      if (task.phase === "travel" && task.act !== "goto") {
        const job = jobForAct(state, actor, task.act, ORDER_SCORE, task.reason, { ordered: task.ordered });
        if (job && assignJob(state, actor, job, events)) continue;
        if (task.ordered) {
          events.push({ type: "note", actor: actor.id,
            text: `${actor.name} can't ${taskLabel(task.act)} here.` });
        }
      }
      decide(state, actor, events);
      continue;
    }
    if (state.step >= actor.decideStep) decide(state, actor, events);
  }
  // The dead keep no queue or task.
  for (const actor of state.actors) {
    if (actor.dead && (actor.task || actor.queue.length)) {
      actor.task = null;
      actor.queue = [];
    }
  }
}

// ---- Delegation (the hero's orders) ----

export function enqueueJob(
  state: SimState, actor: ActorState, entry: QueuedJob, events: SimEvent[],
): string | null {
  if (actor.queue.length >= QUEUE_MAX) return `${actor.name}'s queue is full`;
  actor.queue.push(entry);
  events.push({ type: "jobQueued", actor: actor.id,
    action: entry.kind === "do" ? entry.action : entry.kind });
  // Idle companions take it up at once (urgent needs still first);
  // a task under way is not interrupted.
  if (!engaged(actor) && !actor.asleep) actor.decideStep = Math.min(actor.decideStep, state.step);
  return null;
}

// Order one companion to do an act now, or queue it. A direct order
// replaces current work; the queue behind it is kept.
export function applyDelegate(
  state: SimState, actor: ActorState, action: string,
  opts: { target?: number; queue?: boolean; together?: boolean },
  events: SimEvent[],
): string | null {
  if (opts.queue) {
    return enqueueJob(state, actor,
      opts.target === undefined ? { kind: "do", action } : { kind: "do", action, target: opts.target },
      events);
  }
  const job = jobForAct(state, actor, action, ORDER_SCORE, "as you asked",
    { target: opts.target, ordered: true, together: opts.together });
  if (!job) return `${actor.name} can't ${taskLabel(action)} here`;
  if (!assignJob(state, actor, job, events)) return `${actor.name} can't get to that`;
  events.push({ type: "note", actor: actor.id, text: `${actor.name}: ${taskLabel(job.act)} — as you asked.` });
  return null;
}

// Everyone do X: gather acts share one spot (the hero's nearest),
// claims waived; camp-sense acts still redirect (no second fire).
export function applyDelegateAll(
  state: SimState, action: string, target: number | undefined, events: SimEvent[],
): string | null {
  const crew = companionsOf(state);
  if (!crew.length) return "no companions to order";
  const hero = heroOf(state);
  let shared = target;
  if (shared === undefined && TOGETHER_ACTS.includes(action) && hero) {
    shared = targetFor(state, hero, action, { together: true })?.id;
  }
  let done = 0;
  for (const actor of crew) {
    if (!applyDelegate(state, actor, action, { target: shared, together: true }, events)) done += 1;
  }
  return done ? null : `nobody can ${taskLabel(action)} here`;
}

// Share a list of jobs out (old delegate.js): each job to the
// best-placed companion -- least already lined up, then skill,
// then how well off they are. A second job queues.
export function applyShareJobs(state: SimState, actions: string[], events: SimEvent[]): string | null {
  const crew = companionsOf(state);
  if (!crew.length) return "no companions to share jobs with";
  const load = (a: ActorState): number => a.queue.length + (engaged(a) ? 1 : 0);
  let done = 0;
  for (const action of actions) {
    const ranked = [...crew].sort((a, b) =>
      load(a) - load(b) || skillOf(b, action) - skillOf(a, action) ||
      worstNeed(b) - worstNeed(a) || a.id - b.id);
    for (const actor of ranked) {
      const reason = load(actor) > 0
        ? enqueueJob(state, actor, { kind: "do", action }, events)
        : applyDelegate(state, actor, action, {}, events);
      if (!reason) { done += 1; break; }
    }
  }
  return done ? null : "nobody could take those jobs";
}

// A stance change (or split: work apart) is a change of plan: the
// queue is cleared and current work dropped, then the decision
// loop re-decides under the new stance at once.
export function applyStance(
  state: SimState, actor: ActorState, stance: Stance, events: SimEvent[],
): void {
  actor.queue = [];
  interruptAction(actor, "newOrder", events);
  actor.order = null;
  actor.task = null;
  clearMovement(actor);
  actor.stance = stance;
  actor.decideStep = state.step;
  events.push({ type: "stanceSet", actor: actor.id, stance });
}
