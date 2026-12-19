// Strain collapse (plan.md section 5): at full strain the host's head
// gives out and he sleeps where he stands, with a suspicion spike. It
// rides the exhaustion collapse (sim/needs.ts): the same timer, the
// same wake, and sleep heals strain at the asleep rate, so he comes
// round well under 100 and cannot collapse again at once. No RNG.
import { COLLAPSE_SUSPICION, STRAIN_COLLAPSE, addSuspicion } from "../rules/mind.ts";
import { COLLAPSE_STEPS } from "../rules/needs.ts";
import { interruptAction } from "./actions.ts";
import type { SimEvent } from "./events.ts";
import type { ActorState } from "./state.ts";

export function strainCollapse(hero: ActorState, events: SimEvent[]): void {
  if (hero.dead || hero.asleep || hero.mind.strain < STRAIN_COLLAPSE) return;
  interruptAction(hero, "collapsed", events);
  hero.order = null;
  hero.asleep = true;
  hero.collapseStepsLeft = COLLAPSE_STEPS;
  hero.mind.pending = null; // the thought he was about to act on is lost
  addSuspicion(hero.mind, COLLAPSE_SUSPICION);
  events.push({ type: "note", actor: hero.id, text: "His head gives out. He staggers and falls asleep where he stands." });
}
