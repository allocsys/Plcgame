// Role bias (FLOW-2): the same candidate list, tilted by who is asking.
// Routine work only: urgent needs (score >= URGENT) and orders pass
// through untouched. Pure: same state, same list, no RNG.

import { SKILLS, skillLevelFromXp } from "../rules/actions.ts";
import { LENDING } from "../rules/companions.ts";
import type { Role } from "../rules/roles.ts";
import {
  CAREFUL_FAR, CAREFUL_NIGHT, LEND_BONUS, SPREAD_ACT, isCareful, lendsHand,
  refusesBuild, roleBias, roleOf,
} from "../rules/roles.ts";
import { daylightAtStep } from "../rules/weather.ts";
import type { Job } from "./party-ai.ts";
import { campCentre, dist } from "./party-ai.ts";
import type { ActorState, SimState } from "./state.ts";
import { findEntity, livingParty } from "./state.ts";

export const URGENT = 90;
const FAR_FROM_CAMP = 12;
const OUTDOOR = ["fish", "hunt", "forage", "chop", "gather", "dig"];
const SPREAD_ACTS = ["fish", "hunt"];

export function levelsOf(actor: ActorState): Record<string, number> {
  const levels: Record<string, number> = {};
  for (const skill of SKILLS) levels[skill] = skillLevelFromXp(actor.skillXp[skill]);
  return levels;
}
export const roleFor = (actor: ActorState): Role =>
  roleOf({ levels: levelsOf(actor), background: actor.background, traits: actor.traits, seed: actor.id });

const holders = (state: SimState, actor: ActorState, act: string): number =>
  livingParty(state).filter((o) => o.id !== actor.id &&
    (o.task?.act ?? o.action?.actionId) === act).length;

export function applyRoles(state: SimState, actor: ActorState, jobs: Job[]): Job[] {
  const role = roleFor(actor);
  const night = daylightAtStep(state.step) < 0.35;
  const centre = campCentre(state, actor);
  const out: Job[] = [];
  for (const job of jobs) {
    if (job.ordered || job.score >= URGENT) { out.push(job); continue; }
    if (refusesBuild(role, job.act, actor.traits)) continue;
    let score = job.score + roleBias(role, job.act, actor.traits);
    if (job.reason === LENDING && lendsHand(actor.traits)) score += LEND_BONUS;
    if (isCareful(actor.traits) && OUTDOOR.includes(job.act)) {
      if (night) score += CAREFUL_NIGHT;
      const spot = job.target !== undefined ? findEntity(state, job.target) : undefined;
      if (spot && dist(spot, centre) > FAR_FROM_CAMP) score += CAREFUL_FAR;
    }
    if (SPREAD_ACTS.includes(job.act)) score += SPREAD_ACT * holders(state, actor, job.act);
    out.push(score === job.score ? job : { ...job, score });
  }
  return out;
}
