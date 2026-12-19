// Daily rhythm jobs (FLOW-3): midday favours foraging, hunting and
// gathering; at dusk the work-stance party and the idle hero come back to
// the lit fire, sit down and eat together; at night companions turn in
// under the shelter when one stands. Needs and orders pass untouched.
// Pure: same state, same list, no RNG.

import { HELP_RANGE, CAMP_RANGE } from "../rules/companions.ts";
import {
  DUSK_HOME_SCORE, MIDDAY_ACTS, MIDDAY_BONUS, SIT_SCORE, SUPPER_BELOW, SUPPER_SCORE,
  TURN_IN_SCORE, phaseAt,
} from "../rules/rhythm.ts";
import { buildingsOf } from "./camp.ts";
import { mealPick } from "./meals.ts";
import type { Job } from "./party-ai.ts";
import { campCentre, dist, jobForAct, nearestLitFire } from "./party-ai.ts";
import { URGENT } from "./role-bias.ts";
import type { ActorState, SimState } from "./state.ts";

export function rhythmPass(state: SimState, actor: ActorState, jobs: Job[], isHero: boolean): Job[] {
  const phase = phaseAt(state.step);
  const out = phase === "midday"
    ? jobs.map((job) => job.ordered || job.score >= URGENT || !MIDDAY_ACTS.includes(job.act)
      ? job : { ...job, score: job.score + MIDDAY_BONUS })
    : jobs;
  // Followers stay with the hero and guards at camp: only free hands keep the rhythm.
  if (!isHero && actor.stance !== "work") return out;
  const extra: Job[] = [];
  const fire = nearestLitFire(state, actor);
  if (phase === "dusk" && fire) {
    if (dist(actor, fire) > HELP_RANGE) {
      extra.push({ act: "goto", score: DUSK_HOME_SCORE, reason: "dusk: back to the fire", x: fire.x, y: fire.y });
    } else {
      const item = actor.needs.hunger < SUPPER_BELOW ? mealPick(state, actor, true) : null;
      const supper = item ? jobForAct(state, actor, "eat", SUPPER_SCORE, "supper at the fire", { item }) : null;
      if (supper) extra.push(supper);
      extra.push({ act: "wait", score: SIT_SCORE, reason: "sitting at the fire" });
    }
  }
  if (phase === "night" && !isHero && actor.needs.energy < 72) {
    const centre = campCentre(state, actor);
    const roof = buildingsOf(state, "shelter").find((s) => dist(s, centre) <= CAMP_RANGE);
    if (roof && dist(actor, roof) > 2.5) {
      extra.push({ act: "goto", score: TURN_IN_SCORE, reason: "night: turning in under the roof", x: roof.x, y: roof.y });
    }
  }
  return extra.length ? [...out, ...extra] : out;
}
