// The sneak toggle of direct control (plan.md section 4). Ctrl toggles
// rather than holds, so that Ctrl+W can never close the tab mid-walk.
import type { SimState } from "../sim/state.ts";

export function createSneakButton(root: HTMLElement, hooks: { state(): SimState; set(on: boolean): void }) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "sneak-toggle";
  button.textContent = "Sneak";
  root.append(button);
  const toggle = (): void => hooks.set(!hooks.state().actors[0]?.sneak);
  button.addEventListener("pointerdown", (e) => { e.preventDefault(); toggle(); });
  window.addEventListener("keydown", (e) => {
    if (e.key === "Control" && !e.repeat) toggle();
  });
  return {
    update(): void {
      const hero = hooks.state().actors[0];
      button.hidden = !hero || hero.dead;
      button.setAttribute("aria-pressed", String(!!hero?.sneak));
    },
  };
}
