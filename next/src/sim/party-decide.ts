// Companion decision loop (plan.md Slice 4, S4-T2): ranked
// candidate jobs per stance (old planning/party.js
// candidatesFor, simplified to the acts and entities that exist),
// urgent needs first between jobs, and the work queue. Job
// building/claims live in sim/party-ai.ts; the hero's orders and
// persuasion live in sim/party-orders.ts.
import { actionDef, skillLevelFromXp } from "../rules/actions.ts";
import { COLD_WAKE, WARMED } from "./sleep.ts";
import { DECISION_INTERVAL_STEPS, FOLLOW_SLACK, HELP_RANGE, HERO_IDLE_STEPS, HERO_LEASH, LENDING } from "../rules/companions.ts";
import { FOOD_TARGET, GOAL_KINDS, WOOD_TARGET, fallbackScore } from "../rules/camp-goals.ts";
import { FIRE_LOW, WOOD } from "../rules/fire.ts";
import { itemDef, waterCap } from "../rules/items.ts";
import { ticksToSteps } from "../rules/time-scale.ts";
import { moodFollowWillingness } from "../rules/bonds.ts";
import { daylightAtStep } from "../rules/weather.ts";
import { interruptAction } from "./actions.ts";
import { nearLitFire } from "./context.ts";
import type { SimEvent } from "./events.ts";
import { countOf, rawCount } from "./inventory.ts";
import { foresightJobs } from "./foresight.ts";
import { goalDone, goalJobs } from "./camp-goals.ts";
import { applyRoles } from "./role-bias.ts";
import { rhythmPass } from "./rhythm.ts";
import { scoutDone, scoutJobs } from "./scouting.ts";
import { tendDone, threatNotes, threatPass } from "./threats.ts";
import { wantsPass } from "./wants.ts";
import { mealJobs } from "./meal-jobs.ts";
import { mealNext } from "./meals.ts";
import { clearMovement } from "./movement.ts";
import { heroTends } from "./hero-leads.ts";
import type { NeedClass } from "./party-split.ts";
import { SPREAD_PENALTY, holdersOf } from "./party-split.ts";
import type { Job, TargetOpts } from "./party-ai.ts";
import { assignJob, engaged, campCentre, dist, jobForAct, nearestLitFire, readyFood, taskLabel } from "./party-ai.ts";
import { colonyOn, colonists, defenceJob, pullColonyJob, rosterJob, rosterPhase } from "./colony.ts";
import { takeoverOn } from "./daimon-state.ts"; // C-4 takeover stands decide down
import type { ActorState, QueuedJob, SimState } from "./state.ts";
import { companionsOf, heroOf, livingParty } from "./state.ts";
// An ordered or queued job's score: routine work sits below it,
// urgent needs above it (old candidatesFor order score 92).
export const ORDER_SCORE = 92;
export const skillOf = (actor: ActorState, act: string): number => {
  const skill = actionDef(act)?.skill;
  return skill ? skillLevelFromXp(actor.skillXp[skill]) : 0;
};
export const partyCount = (state: SimState, item: string): number =>
  livingParty(state).reduce((n, a) => n + countOf(a, item), 0);
export const partyFood = (state: SimState): number =>
  livingParty(state).reduce(
    (n, a) => n + Object.keys(a.inv).reduce(
      (m, k) => m + (itemDef(k)?.eat ? countOf(a, k) : 0), 0), 0);
// Ranked candidate jobs for one companion. Pure reading of state.
export function candidates(state: SimState, actor: ActorState): Job[] {
  const hero = heroOf(state);
  // The hero runs this same list when idle (hero autonomy): the Work
  // branch, never follow/guard, with gathering kept near the camp.
  const isHero = hero !== undefined && hero.id === actor.id;
  const party = livingParty(state);
  const partyFoodTotal = partyFood(state), partyWood = partyCount(state, "wood"), partyStones = partyCount(state, "stones"); // pure probe: totals once
  const out: Job[] = [];
  const add = (job: Job | null): void => { if (job) out.push(job); };
  const job = (act: string, score: number, reason: string, opts = {}): void =>
    add(jobForAct(state, actor, act, score, reason, opts));
  const leash: TargetOpts = isHero || colonyOn(state) ? { near: campCentre(state, actor), range: HERO_LEASH } : {}; // C-5 colony leash
  const needs = actor.needs;
  const night = daylightAtStep(state.step) < 0.35;
  const fire = nearestLitFire(state, actor);
  const fireLow = fire !== null && fire.fuelSteps <= ticksToSteps(FIRE_LOW) + dist(actor, fire) * 12;
  // Others already on this need class: take it later (todo #15).
  const spread = (cls: NeedClass): number => SPREAD_PENALTY * holdersOf(state, actor, cls);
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
    else job("chop", score - 6, "firewood for the camp fire", leash);
  };
  // Urgent personal needs interrupt any stance between jobs.
  // Parched outranks any food job (its skill bonus once let fishing win to death).
  if (needs.thirst < 50) { const sc = 120 - needs.thirst + (needs.thirst < 30 ? 60 : 0);
    job("drink", sc, "thirsty", leash); if (colonyOn(state)) job("drink", sc - 25, "thirsty, far water"); }
  if (needs.hunger < 50) {
    if (readyFood(actor)) job("eat", 118 - needs.hunger, "hungry");
    else if (rawCount(actor) > 0 && nearLitFire(state, actor.x, actor.y)) {
      job("cook", 112 - needs.hunger, "hungry, food is raw");
    } else if (rawCount(actor) > 0 && fire) {
      add({ act: "goto", score: 111 - needs.hunger, reason: "hungry, raw food to the fire", x: fire.x, y: fire.y });
    } else if (rawCount(actor) > 0) fireJob(111 - needs.hunger, "hungry, raw food needs a fire");
    else foodJob(110 - needs.hunger, "hungry", leash);
  }
  if ((actor.injury > 0 || actor.illness > 0) && (countOf(actor, "herbs") > 0 || countOf(actor, "medicine") > 0)) {
    job("treat", 105 + Math.max(actor.injury, actor.illness) * 8, "hurt");
  }
  if (isHero && (actor.injury > 0 || actor.illness > 0) && !countOf(actor, "herbs") && !countOf(actor, "medicine")) {
    // No remedy in the pack: marsh first (best herb odds), then forest.
    const hurt = 100 + Math.max(actor.injury, actor.illness) * 4;
    job("forage", hurt, "ill, looking for herbs", { ...leash, kinds: ["swamp"] });
    job("forage", hurt - 2, "ill, looking for herbs", { ...leash, kinds: ["tree"] });
    if (!colonyOn(state)) job("forage", hurt - 4, "ill, looking for herbs", { kinds: ["swamp"] });
  }
  if (needs.energy < 32 && (needs.warmth > COLD_WAKE || nearLitFire(state, actor.x, actor.y))) add({ act: "sleep", score: 112 - needs.energy, reason: "worn out" });
  const phase = rosterPhase(state, actor), roster = rosterJob(state, actor, fire !== null, fireLow, fire?.fuelSteps); // C-3 roster
  if (roster) { if (roster.act === "sleep" || roster.act === "wait") add(roster); else job(roster.act, roster.score, roster.reason, leash); }
  const defence = defenceJob(state, actor); if (defence) add(defence); // C-5 gate/home/watch
  if (needs.warmth < 42 && !nearLitFire(state, actor.x, actor.y)) {
    if (fire && dist(actor, fire) <= 8) {
      add({ act: "goto", score: 104 - needs.warmth, reason: "cold, the camp fire is near", x: fire.x, y: fire.y });
    } else fireJob(104 - needs.warmth, "cold");
  } else if (needs.warmth < WARMED && nearLitFire(state, actor.x, actor.y)) add({ act: "wait", score: 85, reason: "warming by the fire" });
  if (!isHero && actor.stance === "follow" && hero && !hero.dead) {
    const heroMoving = hero.order?.kind === "moveTo" || hero.order?.kind === "steer" ||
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
      } else if (heroAct === "fire" || heroAct === "stoke" || (heroAct && GOAL_KINDS.includes(heroAct))) {
        // The hero raises a camp goal: fetch the wood or stones it eats.
        const stony = heroAct === "firepit" || heroAct === "storage" || heroAct === "bench";
        if (stony && partyStones < 4) job("gather", 69, LENDING, nearHero);
        job("chop", 68, LENDING, nearHero);
      } else if (hero.asleep || needs.energy < 45 || actor.mood < 35) {
        // Low spirits rest beside the hero instead of odd jobs
        // (old mood followWillingness, S4-T3).
        add({ act: "sleep", score: 60 + (1 - moodFollowWillingness(actor.mood)) * 10,
          reason: `resting beside ${hero.name}` });
      } else if (!heroMoving) {
        // Odd jobs close by, only what the party is short of.
        if (rawCount(actor) > 0 && nearLitFire(state, actor.x, actor.y)) job("cook", 62, LENDING, nearHero);
        if (waterCap(actor.inv) > actor.water.clean + actor.water.dirty) job("fill", 58, LENDING, nearHero);
        if (partyFoodTotal < party.length * 2) job("forage", 56, LENDING, nearHero);
        if (partyWood < party.length * 4) job("chop", 54, LENDING, nearHero);
        if (dist(actor, hero) > FOLLOW_SLACK) follow();
      }
      add({ act: "wait", score: 30, reason: `with ${hero.name}` });
    }
  } else if (!isHero && actor.stance === "guard") {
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
      else job("chop", 80, "firewood for the camp fire", leash);
    }
    if (!fire && night) fireJob(84, "night coming, camp needs a fire");
    if (partyFoodTotal < party.length * 2) foodJob(74 - spread("food"), "the party is short of food", leash);
    if (partyWood < party.length * 4) {
      job("chop", 70 + skillOf(actor, "chop") * 3 - spread("wood"), "the party is short of wood", leash);
    }
    if (isHero && actor.water.dirty > 0 && fire) job("boil", 63, "dirty water to boil");
    if (waterCap(actor.inv) > actor.water.clean + actor.water.dirty) job("fill", 62 - spread("water"), "containers are not full");
    else if (needs.thirst < 70) job("drink", 64, "thirsty");
    if (readyFood(actor) && needs.hunger < 68) job("eat", 66, "hungry");
    if (rawCount(actor) >= 2 && nearLitFire(state, actor.x, actor.y)) job("cook", 64, "raw food to cook");
    // Food going off is eaten, cooked, dried, salted or stashed (todo #22).
    for (const meal of mealJobs(state, actor)) add(meal);
    if (partyStones < 4) job("gather", 53 + skillOf(actor, "gather") * 3 - spread("stones"), "stones for the camp", leash);
    if (!countOf(actor, "spear") && !actor.tools.spear && countOf(actor, "wood") >= WOOD.spear) {
      job("make", 56, "no spear in hand", { item: "spear" });
    }
    if (!waterCap(actor.inv) && countOf(actor, "bamboo") >= 1 && countOf(actor, "leaves") >= 1) {
      job("make", 54, "nothing to carry water in", { item: "flask" });
    }
    // Far-sighted minds plan ahead: gear, firewood, a roof (todo #21).
    for (const planned of foresightJobs(state, actor, {
      foodShort: partyFoodTotal < party.length * 2, partySize: party.length,
      partyWood: partyWood, leash,
    })) add(planned);
    // The camp goal ladder: roof, firepit, rack, storage, bench...
    for (const goal of goalJobs(state, actor, leash)) add(goal);
    for (const trip of scoutJobs(state, actor)) add(trip);
    // The hero does not turn in for the night on his own (only when
    // worn out, above): sleeping speeds time up and that is the player's call.
    if (!isHero && night && fire && needs.energy < 72) {
      add({ act: "sleep", score: 58, reason: "night, resting by the fire" });
    }
    if (isHero) {
      // Left alone he keeps near the group: back to camp when strayed.
      const centre = campCentre(state, actor);
      if (dist(actor, centre) > HERO_LEASH / 2) {
        add({ act: "goto", score: 38, reason: "back to camp", x: centre.x, y: centre.y });
      }
    }
    // Fallbacks stand down once the stock is comfortable, so goals win.
    foodJob(fallbackScore(36, partyFoodTotal, FOOD_TARGET, party.length), "keeping the party fed", leash);
    job("chop", fallbackScore(34 + skillOf(actor, "chop") * 3, partyWood, WOOD_TARGET, party.length),
      "keeping the wood pile up", leash);
    add({ act: "wait", score: 10, reason: "nothing pressing" });
  }
  // One candidate per claim (the best-scoring), ranked.
  const byClaim = new Map<string, Job>();
  const tilted = rhythmPass(state, actor, isHero ? out : applyRoles(state, actor, out), isHero);
  for (const candidate of wantsPass(state, actor, threatPass(state, actor, tilted, isHero), isHero)) {
    const key = candidate.claim ?? `${candidate.act}:${candidate.item ?? ""}`;
    const held = byClaim.get(key);
    if (!held || candidate.score > held.score) byClaim.set(key, candidate);
  }
  return [...byClaim.values()].filter((j) => (phase !== "watch" || j.act !== "sleep" || j.score >= 100) &&
    !(colonyOn(state) && night && j.score < 100 && !j.ordered && // C-5 night: hearth/needs only
      !["stoke", "fire", "chop", "goto", "wait", "cook", "eat", "drink", "treat", "sleep"].includes(j.act)),
  ).sort((a, b) => b.score - a.score || a.act.localeCompare(b.act));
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
  const nightDefer = colonyOn(state) && daylightAtStep(state.step) < 0.35 && queued &&
    !["stoke", "fire", "chop", "goto", "wait", "cook", "eat", "drink", "treat", "sleep"].includes(queued.act);
  if (queued && !nightDefer && (!best || best.score <= ORDER_SCORE)) {
    actor.queue.shift();
    if (assignJob(state, actor, queued, events)) return;
    events.push({ type: "note", actor: actor.id,
      text: `${actor.name} can't get to that — dropping that job.` });
  }
  // Colony list (C-2): under urgent needs/queue, over routine; null when off.
  const selfServe = best && best.score >= 65 && ["eat", "drink", "treat", "fire", "stoke", "cook"].includes(best.act);
  const listed = !selfServe && (!best || best.score <= 91) ? pullColonyJob(state, actor) : null;
  if (listed && assignJob(state, actor, listed, events)) return;
  for (const candidate of ranked) {
    if (assignJob(state, actor, candidate, events)) return;
  }
  assignJob(state, actor, { act: "wait", score: 0, reason: "nothing pressing" }, events);
}
// Hero autonomy: true when the hero is on his own this step, so the
// loop below treats him like a Work companion. While he has an order,
// action or sleep of his own (hero.task empty) the delay restarts. An
// auto task sits in hero.task, which every hero command clears, so any
// tap hands control straight back. While the UI holds autonomy (a
// sheet or the wheel is open) he starts nothing new: an idle hero's
// delay restarts, so he waits a beat after the menu closes; a job
// under way carries on. No RNG, no clock: same state, same
// choice.
export function heroAutonomous(state: SimState, hero: ActorState): boolean {
  if (!state.heroAuto || hero.dead) return false;
  if (state.heroAutoHold) {
    if (!hero.task) hero.decideStep = Math.max(hero.decideStep, state.step + HERO_IDLE_STEPS);
    return false;
  }
  if (hero.task) return true;
  if (engaged(hero) || hero.asleep) {
    hero.decideStep = state.step + HERO_IDLE_STEPS;
    return false;
  }
  return state.step >= hero.decideStep;
}
// Switch hero autonomy on for a real game (boot or load); the idle
// delay starts now, so he waits for the player's first tap.
export function startHeroAutonomy(state: SimState): void {
  state.heroAuto = true;
  const hero = heroOf(state);
  if (hero) hero.decideStep = state.step + HERO_IDLE_STEPS;
}
// The per-step companion update, before movement/actions advance:
// finished tasks clear and re-decide at once (urgent needs and
// queued jobs between jobs), engaged companions are left alone -- a
// task under way is not interrupted -- except followers, who drop
// a lending job to keep up when the hero moves off.
export function updateCompanions(state: SimState, events: SimEvent[]): void {
  threatNotes(state, events);
  const hero = heroOf(state);
  // Colony: cap-6 colonists, host included; direct untouched.
  const actors = colonyOn(state) ? colonists(state).filter((a) => a !== hero) : companionsOf(state);
  if (hero && (colonyOn(state) ? colonists(state).includes(hero) : heroAutonomous(state, hero))) {
    // A leader looks after the party on the decision beat, mid-job too.
    if (state.step % DECISION_INTERVAL_STEPS === 0) heroTends(state, hero, events);
    actors.push(hero);
  }
  for (const actor of actors) {
    if (takeoverOn(state, actor)) continue; // C-4: daimon has their hands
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
      goalDone(state, actor, task, events);
      tendDone(state, actor, task, events);
      if (scoutDone(state, actor, task, events)) continue;
      // A meal goes on until full, a bite at a time (todo #22).
      if (task.act === "eat" && !task.ordered) {
        const bite = mealNext(state, actor);
        if (bite && assignJob(state, actor,
          { act: "eat", score: ORDER_SCORE, reason: "finishing the meal", item: bite }, events)) continue;
      }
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
