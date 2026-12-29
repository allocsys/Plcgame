// What the daimon offers and what taking it gives (plan.md section 7).
// sim/daimon.ts decides when to ask; this file picks the gift and pays it.
import { hardness } from "./hardness.ts";
import { actionDef, skillLevelFromXp, type SkillName } from "../rules/actions.ts";
import * as D from "../rules/daimon.ts";
import { nudgeUpkeep } from "../rules/infection.ts";
import { addStrain } from "../rules/mind.ts";
import { LOW } from "../rules/needs.ts";
import { perksAt } from "../rules/parasite.ts";
import { isNightAtStep } from "../rules/weather.ts";
import { wakeActor } from "./needs.ts";
import type { SimEvent } from "./events.ts";
import { huntable } from "./game.ts";
import { carrierCount, earnXp } from "./parasite.ts";
import { trainSkill } from "./skill-xp.ts";
import { hostOthers, isHost } from "./colony-roster.ts";
import type { ActorState, EntityState, SimState } from "./state.ts";
import { daimonOf } from "./daimon-state.ts";
import { spiteful } from "./daimon-wants.ts";

export const HUNT_RANGE = 8;
const LONG_WORK = 40; // steps: work worth lending arms to

export const wolfNear = (state: SimState, at: { x: number; y: number }, range: number): EntityState | undefined =>
  state.entities.find((e) => e.kind === "predator" && Math.hypot(e.x - at.x, e.y - at.y) <= range);

const emptyNeed = (hero: ActorState): D.SparedNeed | undefined =>
  (["thirst", "hunger", "warmth", "energy"] as const).find((n) => hero.needs[n] <= (n === "energy" ? LOW / 4 : 0));

// The skill his work is teaching him, if it is long enough to matter.
const workedSkill = (hero: ActorState): SkillName | null =>
  hero.action && hero.action.totalSteps > LONG_WORK ? actionDef(hero.action.actionId)?.skill ?? null : null;

const chased = (state: SimState, hero: ActorState): boolean => {
  const mode = wolfNear(state, hero, HUNT_RANGE)?.animalMode;
  return mode === "chase" || mode === "windup" || mode === "charge";
};

// Someone beside him has just turned him down or bargained.
const rebuffed = (state: SimState, hero: ActorState): boolean => hostOthers(state).some((c) =>
  (c.counter || state.step < c.askWaitStep) && Math.hypot(c.x - hero.x, c.y - hero.y) <= D.TALK_RANGE);

// The most pressing thing he could use, among what its level has unlocked.
export function wantedOffer(state: SimState, hero: ActorState): D.OfferKind | null {
  const open = (kind: D.OfferKind): boolean => state.parasite.level >= D.OFFER_LEVEL[kind];
  const spared = state.daimon?.spare && state.step < state.daimon.spare.until;
  if (open("endure") && !spared && emptyNeed(hero)) return "endure";
  if (open("flight") && chased(state, hero)) return "flight";
  if (open("tongue") && rebuffed(state, hero)) return "tongue";
  const skill = workedSkill(hero);
  if (open("knowing") && skill && skillLevelFromXp(hero.skillXp[skill]) < 1) return "knowing";
  if (wolfNear(state, hero, HUNT_RANGE) || (hero.action && hero.action.totalSteps > LONG_WORK)) return "strength";
  const game = state.entities.some((e) => huntable(e) && Math.hypot(e.x - hero.x, e.y - hero.y) <= HUNT_RANGE);
  return isNightAtStep(state.step) || game ? "sight" : null;
}

export const OFFER_LINES: Readonly<Record<D.OfferKind, string>> = {
  strength: "Let me lend you my arms.",
  sight: "Let me look for you.",
  flight: "Let me run for you.",
  endure: "Let me carry this for a while.",
  knowing: "Let me show you how it is done.",
  tongue: "Let me speak. They will say yes.",
};

// Enough xp to stand one skill level higher.
function learn(state: SimState, hero: ActorState, skill: SkillName, events: SimEvent[]): void {
  const level = skillLevelFromXp(hero.skillXp[skill]);
  let gain = 0;
  while (skillLevelFromXp((hero.skillXp[skill] ?? 0) + gain) === level && gain < 1000) gain += 1;
  trainSkill(state, hero, skill, gain, events);
}

function give(state: SimState, hero: ActorState, kind: D.OfferKind, events: SimEvent[]): string {
  const daimon = daimonOf(state);
  if (kind === "endure") {
    const need = emptyNeed(hero) ?? "hunger";
    daimon.spare = { need, until: state.step + D.ENDURE_STEPS };
    if (need === "energy") wakeActor(hero, events);
    return `You stop feeling the ${need === "energy" ? "weariness" : need === "warmth" ? "cold" : need}.`;
  }
  if (kind === "knowing") {
    const skill = workedSkill(hero) ?? "crafting";
    learn(state, hero, skill, events);
    return "Your hands move as if they had done this for years.";
  }
  daimon.boost = { kind, until: state.step + D.BOOST_STEPS[kind] };
  if (kind === "tongue") {
    for (const mate of hostOthers(state)) mate.askWaitStep = 0; // ask again at once
    return "The right words are waiting on your tongue. Ask.";
  }
  if (kind === "flight") return "Your legs stop asking you how tired they are.";
  return kind === "strength" ? "Your arms fill with someone else's strength." : "The dark thins. You see what moves.";
}

export function acceptOffer(state: SimState, hero: ActorState, events: SimEvent[]): string | null {
  const daimon = daimonOf(state);
  const offer = state.newPlay && isHost(state, hero) ? daimon.offer : null;
  if (!offer) return "nothing is offered";
  delete daimon.offer;
  daimon.refused = 0;
  const cost = D.offerCost(offer.kind);
  const line = give(state, hero, offer.kind, events);
  // A fulfilled want pays for this one; a refused one makes it cost more.
  if (daimon.freeOffer) delete daimon.freeOffer;
  else {
    daimon.hold = Math.min(D.HOLD_MAX, daimon.hold + cost.hold * hardness(state, hero));
    // A stronger voice asks less of him.
    // Each carrier splits the voice's attention, so a gift strains more.
    addStrain(hero.mind, nudgeUpkeep(carrierCount(state)) * cost.strain * perksAt(state.parasite.level).toll * (spiteful(state) ? D.SPITE_STRAIN : 1));
  }
  earnXp(state, D.OFFER_XP, events);
  events.push({ type: "note", actor: hero.id, text: line });
  return null;
}
