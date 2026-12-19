// The tutorial strip: one line above the action row while a guided new
// game still has something to learn (see tutorial-model.ts). It never
// takes a tap, and hides while a sheet or the wheel is open. DOM only.
import type { SimState } from "../sim/state.ts";
import { tutorialModel } from "./tutorial-model.ts";
import type { TutorialStep } from "./tutorial-model.ts";

export interface TutorialCue {
  readonly element: HTMLElement;
  // Returns the step that is pending (shown or not), so the caller can
  // point at the tab that answers it.
  update(state: SimState, covered: boolean): TutorialStep | null;
}

export function createTutorialCue(): TutorialCue {
  const element = document.createElement("div");
  element.className = "hud-tutorial";
  element.hidden = true;
  let shown = "";
  return {
    element,
    update(state, covered) {
      const model = tutorialModel(state);
      const text = covered ? "" : model.text;
      if (text !== shown) {
        shown = text;
        element.textContent = text;
        element.hidden = text === "";
      }
      return model.step;
    },
  };
}
