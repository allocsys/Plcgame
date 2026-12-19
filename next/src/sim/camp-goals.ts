// Camp goals (FLOW-1): left alone, a party grows its camp instead of
// chopping forever. The hero and Work-stance companions share one ladder
// (rules/camp-goals.ts): fetch what the next goal is short of, then raise
// it at the camp. One claim per goal, so two people never raise two of
// the same. Candidates only; party-decide ranks them with the rest.
// Pure: same state, same list.

import { BUILDINGS, canPayBuild } from "../rules/buildings.ts";
import { CAMP_RANGE, CLAIM_TTL_STEPS } from "../rules/companions.ts";
import { GOAL_KINDS, goalOf, nextGoal } from "../rules/camp-goals.ts";
import { daylightAtStep } from "../rules/weather.ts";
import { buildingsOf } from "./camp.ts";
import type { SimEvent } from "./events.ts";
import { notThoughtOf } from "./hunch.ts";
import type { Job, TargetOpts } from "./party-ai.ts";
import { campCentre, dist, jobForAct } from "./party-ai.ts";
import type { ActorState, SimState } from "./state.ts";

const standsAtCamp = (state: SimState, kind: string, centre: { x: number; y: number }): boolean =>
  buildingsOf(state, kind).some((entity) => dist(entity, centre) <= CAMP_RANGE);

const claimOf = (kind: string): string => `goal:${kind}`;
function claimedByOther(state: SimState, actor: ActorState, claim: string): boolean {
  return state.actors.some((other) =>
    other.id !== actor.id && !other.dead && other.task?.claim === claim &&
    state.step - other.task.atStep <= CLAIM_TTL_STEPS);
}

export function goalJobs(state: SimState, actor: ActorState, leash: TargetOpts): Job[] {
  const centre = campCentre(state, actor);
  const goal = nextGoal((kind) => standsAtCamp(state, kind, centre));
  if (!goal) return [];
  const daylight = daylightAtStep(state.step);
  if (goal.dayOnly && daylight < 0.5) return [];
  if (notThoughtOf(state, actor, goal.kind)) return [];
  const claim = claimOf(goal.kind);
  if (claimedByOther(state, actor, claim)) return [];
  const recipe = BUILDINGS[goal.kind]?.make ?? {};
  const score = goal.score + (goal.kind === "shelter" && daylight < 0.5 ? 8 : 0);
  const out: Job[] = [];
  const add = (job: Job | null): void => { if (job) out.push(job); };
  // Supplies first: wood from trees, stones from rocks, leaves foraged.
  if (!canPayBuild(actor.inv, recipe)) {
    const short = (item: string): boolean => !canPayBuild(actor.inv, { [item]: recipe[item] ?? 0 });
    if (short("wood")) add(jobForAct(state, actor, "chop", score - 1, `wood for ${goal.why}`, leash));
    else if (short("stones")) add(jobForAct(state, actor, "gather", score - 1, `stones for ${goal.why}`, leash));
    else if (short("leaves")) add(jobForAct(state, actor, "forage", score - 1, `leaves for ${goal.why}`, leash));
    return out;
  }
  // Build where the camp is, not where the builder happens to stand.
  if (dist(actor, centre) <= CAMP_RANGE) {
    const built = jobForAct(state, actor, goal.kind, score, goal.why);
    if (built) add(built.act === goal.kind ? { ...built, claim } : built);
  } else {
    add({ act: "goto", score, reason: `${goal.why}: back to camp`, x: centre.x, y: centre.y, claim });
  }
  return out;
}

// A goal build that just finished earns one camp line for the feed
// and journal. Called when a task ends; a build that failed at once
// (younger than FAIL_STEPS) or stands nowhere near says nothing.
const FAIL_STEPS = 60;
export function goalDone(
  state: SimState, actor: ActorState,
  task: { act: string; atStep: number }, events: SimEvent[],
): void {
  if (!GOAL_KINDS.includes(task.act) || state.step - task.atStep < FAIL_STEPS) return;
  const goal = goalOf(task.act);
  if (!goal) return;
  const stands = buildingsOf(state, goal.kind).some((entity) => dist(entity, actor) <= 1.5);
  if (stands) events.push({ type: "note", actor: actor.id, text: goal.done });
}
