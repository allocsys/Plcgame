// The fast-forward control: one small button under the clock. A tap steps
// through x1, x2, x4, x8 and Auto (rules/pace.ts nextPace). Its own file
// and style so hud.ts (near its line cap) stays untouched.
import "./hud-pace.css";
import { nextPace } from "../rules/pace.ts";
import type { PaceSetting } from "../rules/pace.ts";
import { paceView } from "./pace-model.ts";

export interface PaceControl {
  // Called a few times a second with the current setting and live scale.
  update(setting: PaceSetting, scale: number): void;
}

export function createPaceControl(
  root: HTMLElement,
  get: () => PaceSetting,
  set: (setting: PaceSetting) => void,
): PaceControl {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "hud-pace";
  button.addEventListener("click", () => set(nextPace(get())));
  root.appendChild(button);
  let shown = "";
  return {
    update(setting, scale) {
      const view = paceView(setting, scale);
      const key = `${view.label}|${view.running}`;
      if (key === shown) return;
      shown = key;
      button.textContent = view.label;
      button.setAttribute("aria-label", view.hint);
      button.classList.toggle("running", view.running);
    },
  };
}
