// The tutorial prompt (plan.md roadmap P8, open questions 5 and 11): a
// guided new game keeps one line on screen until the player has done
// the thing it asks, rather than leaving it to two passing hint notes.
// First plant a thought, then choose how the voice speaks. Pure: state
// in, plain data out.
import { lessonPending } from "../rules/onboarding.ts";
import type { SimState } from "../sim/state.ts";

export type TutorialStep = "plant" | "tone";

export const TUTORIAL_TEXT: Readonly<Record<TutorialStep, string>> = {
  plant: "Tap a place or a thing to put a thought in his head.",
  tone: "Open the Voice tab and choose how the voice speaks.",
};

export interface TutorialModel {
  step: TutorialStep | null;
  text: string; // empty when there is no step
}

export function tutorialModel(state: SimState): TutorialModel {
  const p = state.parasite;
  const hero = state.actors[0];
  if (state.newPlay || !p.guided || !hero || hero.dead || p.adrift !== null) return { step: null, text: "" };
  const step: TutorialStep | null = lessonPending(p.guided, p.taught) ? "plant" : p.tone === null ? "tone" : null;
  return { step, text: step === null ? "" : TUTORIAL_TEXT[step] };
}
