// Revelations (plan.md section 7): the voice hands him something he
// could not have thought of alone. Insight is a skill leap, Gift a
// permanent +1 to a stat. Both cost a lot of strain, add a lot of
// suspicion when they land, and he can refuse. One RNG draw each from
// state.rng; no lag, the thought either clicks or it does not.

import {
  acceptChance, addStrain, addSuspicion, nudgeCost, openness, recordNudge, stageOf,
  RESIST_SUSPICION, STRAIN_REFUSE,
} from "../rules/mind.ts";
import type { NudgeKind } from "../rules/mind.ts";
import {
  GIFT_SUSPICION, INSIGHT_SUSPICION, canGift, giftFit, giftReady, insightFit, insightXp,
  isSkillName, isStatKey,
} from "../rules/revelations.ts";
import { closeness, eraReached, gatedDef, hunchFit, hunchSuspicion, prerequisiteKnown } from "../rules/hunch.ts";
import { XP_GIFT, XP_HUNCH, XP_INSIGHT } from "../rules/parasite.ts";
import { effectsOf } from "../rules/branches.ts";
import { householdHas } from "./village-tools.ts";
import { toneStrain } from "../rules/tone.ts";
import { revealFit } from "../rules/wants.ts";
import type { ThoughtOutcome } from "../rules/thought-log.ts";
import type { SimEvent } from "./events.ts";
import { feedVoice } from "./discovery-costs.ts";
import { echoReveal } from "./echo-use.ts";
import { earnXp } from "./parasite.ts";
import { nextFloat } from "./rng.ts";
import { logThought } from "./thought-log.ts";
import { trainSkill } from "./skill-xp.ts";
import { wantsOf } from "./wants.ts";
import { revealLore } from "./lore.ts";
import type { ActorState, SimState } from "./state.ts";

function thought(events: SimEvent[], actor: ActorState, text: string): void {
  events.push({ type: "note", actor: actor.id, text });
}

// What he thought of it: said aloud, and kept in the thought log.
function reply(
  state: SimState, actor: ActorState, events: SimEvent[],
  kind: NudgeKind, detail: string, outcome: ThoughtOutcome, text: string,
): void {
  thought(events, actor, text);
  logThought(state, actor, { kind, detail, outcome, text });
}

// Past the refuse band he hears nothing; true when that stopped it.
function tooPressed(
  state: SimState, actor: ActorState, events: SimEvent[], kind: NudgeKind, detail: string,
): boolean {
  if (actor.mind.strain < STRAIN_REFUSE) return false;
  reply(state, actor, events, kind, detail, "wall", "My head is pounding. I can't think straight.");
  return true;
}

// The shared roll: he pays the full price either way, then the
// thought clicks or it does not. Returns true when it landed.
function roll(state: SimState, actor: ActorState, kind: NudgeKind, fit: number): boolean {
  const mind = actor.mind;
  const chance = acceptChance(fit, openness(actor.stats, actor.traits), mind.strain, stageOf(mind.suspicion));
  const draw = nextFloat(state);
  const scholar = kind === "hunch" || kind === "insight"
    ? effectsOf(state.parasite.branches, state.parasite.level).reveal : 1;
  addStrain(mind, nudgeCost(kind, fit, mind.strain) * toneStrain(state.parasite.tone, kind) * scholar);
  recordNudge(mind, { kind, target: null, step: state.step });
  const landed = draw < chance;
  if (landed) feedVoice(state, mind); // a Partner who is given something stops demanding
  return landed;
}

// Returns a reject reason, or null when the thought was heard.
export function applyInsight(
  state: SimState, actor: ActorState, skill: unknown, events: SimEvent[],
): string | null {
  if (!isSkillName(skill)) return "insight needs a skill";
  if (tooPressed(state, actor, events, "insight", skill)) return null;
  const have = actor.skillXp[skill];
  const gain = insightXp(have);
  if (gain <= 0) {
    reply(state, actor, events, "insight", skill, "refused", `There is nothing more I could learn about ${skill}.`);
    return null;
  }
  const insight = echoReveal(state, actor, skill, revealFit(wantsOf(actor), "insight", skill, insightFit(have)));
  if (roll(state, actor, "insight", insight)) {
    addSuspicion(actor.mind, INSIGHT_SUSPICION);
    trainSkill(state, actor, skill, gain, events);
    reply(state, actor, events, "insight", skill, "taken", `Something clicks. ${skill} makes sense to me in a way it never did.`);
    earnXp(state, XP_INSIGHT, events);
  } else {
    addSuspicion(actor.mind, RESIST_SUSPICION);
    reply(state, actor, events, "insight", skill, "refused", `I almost had it... ${skill}. No. It's gone.`);
  }
  return null;
}

// Hunch: the voice plants how to make a gated recipe. The price falls
// with how close he already was (skill, mind, what he carries); a
// recipe he already knows costs nothing.
export function applyHunch(
  state: SimState, actor: ActorState, recipe: unknown, events: SimEvent[],
): string | null {
  const def = gatedDef(recipe);
  if (!def || typeof recipe !== "string") return "hunch needs a recipe he could still learn";
  if (tooPressed(state, actor, events, "hunch", recipe)) return null;
  if (actor.mind.known.includes(recipe)) {
    reply(state, actor, events, "hunch", recipe, "refused", `I already know how to make a ${def.label}.`);
    return null;
  }
  if (!prerequisiteKnown(recipe, actor.mind.known) || !eraReached(recipe, state.parasite.era.index)) {
    reply(state, actor, events, "hunch", recipe, "refused", `I cannot see how, not yet: a ${def.label} needs something I do not know.`);
    return null;
  }
  const fit = hunchFit(closeness(recipe, actor.stats, actor.skillXp, actor.inv));
  const hunch = echoReveal(state, actor, def.skill, revealFit(wantsOf(actor), "hunch", recipe, fit));
  if (roll(state, actor, "hunch", hunch)) {
    actor.mind.known.push(recipe);
    revealLore(state, recipe); // the voice sees it too (CRAFT-UNKNOWN-2)
    addSuspicion(actor.mind, hunchSuspicion(householdHas(state, "press")));
    reply(state, actor, events, "hunch", recipe, "taken", `Wait... I think I see how a ${def.label} is made.`);
    earnXp(state, XP_HUNCH, events);
  } else {
    addSuspicion(actor.mind, RESIST_SUSPICION);
    reply(state, actor, events, "hunch", recipe, "refused", `It is on the tip of my mind... a ${def.label}. No. Gone.`);
  }
  return null;
}

// Gift: +1 to one stat for good. A hard cooldown (three days) and the
// stat cap are checked before any roll, so a refused ask costs nothing.
export function applyGift(
  state: SimState, actor: ActorState, stat: unknown, events: SimEvent[],
): string | null {
  if (!isStatKey(stat)) return "gift needs a stat";
  if (tooPressed(state, actor, events, "gift", stat)) return null;
  if (!giftReady(actor.mind.lastGift, state.step)) {
    reply(state, actor, events, "gift", stat, "refused", "My mind can't take another change so soon.");
    return null;
  }
  const have = actor.stats[stat];
  if (!canGift(have)) {
    reply(state, actor, events, "gift", stat, "refused", "I could not be any better at that.");
    return null;
  }
  if (roll(state, actor, "gift", giftFit(have))) {
    actor.stats[stat] = have + 1;
    actor.mind.lastGift = state.step;
    addSuspicion(actor.mind, GIFT_SUSPICION);
    reply(state, actor, events, "gift", stat, "taken", "Something settles in me for good. I am more than I was.");
    earnXp(state, XP_GIFT, events);
  } else {
    addSuspicion(actor.mind, RESIST_SUSPICION);
    reply(state, actor, events, "gift", stat, "refused", "For a moment I felt something shift, then it was gone.");
  }
  return null;
}
