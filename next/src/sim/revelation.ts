// Insight (plan.md section 7): the voice hands him a skill leap, one
// level of one skill in a single moment. It costs a lot of strain, adds
// a lot of suspicion when it lands, and he can refuse it. One RNG draw
// from state.rng; no lag, the thought either clicks or it does not.

import {
  acceptChance, addStrain, addSuspicion, nudgeCost, openness, recordNudge, stageOf,
  RESIST_SUSPICION, STRAIN_REFUSE,
} from "../rules/mind.ts";
import { INSIGHT_SUSPICION, insightFit, insightXp, isSkillName } from "../rules/revelations.ts";
import type { SimEvent } from "./events.ts";
import { nextFloat } from "./rng.ts";
import { trainSkill } from "./skill-xp.ts";
import type { ActorState, SimState } from "./state.ts";

function thought(events: SimEvent[], actor: ActorState, text: string): void {
  events.push({ type: "note", actor: actor.id, text });
}

// Returns a reject reason, or null when the thought was heard.
export function applyInsight(
  state: SimState, actor: ActorState, skill: unknown, events: SimEvent[],
): string | null {
  if (!isSkillName(skill)) return "insight needs a skill";
  const mind = actor.mind;
  if (mind.strain >= STRAIN_REFUSE) {
    thought(events, actor, "My head is pounding. I can't think straight.");
    return null;
  }
  const have = actor.skillXp[skill];
  const gain = insightXp(have);
  if (gain <= 0) {
    thought(events, actor, `There is nothing more I could learn about ${skill}.`);
    return null;
  }
  const fit = insightFit(have);
  const chance = acceptChance(fit, openness(actor.stats, actor.traits), mind.strain, stageOf(mind.suspicion));
  const roll = nextFloat(state);
  addStrain(mind, nudgeCost("insight", fit, mind.strain));
  if (roll < chance) {
    addSuspicion(mind, INSIGHT_SUSPICION);
    trainSkill(state, actor, skill, gain, events);
    thought(events, actor, `Something clicks. ${skill} makes sense to me in a way it never did.`);
  } else {
    addSuspicion(mind, RESIST_SUSPICION);
    thought(events, actor, `I almost had it... ${skill}. No. It's gone.`);
  }
  recordNudge(mind, { kind: "insight", target: null, step: state.step });
  return null;
}
