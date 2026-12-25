// Attack and dodge in direct control (plan.md section 4): two buttons that
// show while the night hunter is near, and the J and K keys.
import type { SimState } from "../sim/state.ts";

const NEAR = 8; // tiles

export type FightKind = "attack" | "dodge";

export const wolfNear = (state: SimState): boolean => {
  const hero = state.actors[0];
  return !!hero && !hero.dead && state.entities.some((e) =>
    e.kind === "predator" && Math.hypot(e.x - hero.x, e.y - hero.y) <= NEAR);
};

export function createFightButtons(root: HTMLElement, hooks: { state(): SimState; act(kind: FightKind): void }) {
  const bar = document.createElement("div");
  bar.className = "fight-bar";
  bar.hidden = true;
  for (const [kind, label] of [["dodge", "Dodge"], ["attack", "Strike"]] as const) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = `fight-${kind}`;
    button.textContent = label;
    button.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      hooks.act(kind);
    });
    bar.append(button);
  }
  root.append(bar);
  window.addEventListener("keydown", (e) => {
    const kind = e.code === "KeyJ" ? "attack" : e.code === "KeyK" ? "dodge" : null;
    if (!kind || e.repeat) return;
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
    e.preventDefault();
    hooks.act(kind);
  });
  return {
    update(): void {
      bar.hidden = !wolfNear(hooks.state());
    },
  };
}
