// Attack and dodge in direct control (plan.md section 4): two buttons that
// show while the night hunter or game is near, and the J and K keys. Strike goes on
// release; held long enough it is a heavy strike.
import { HEAVY_HOLD_MS } from "../rules/combat.ts";
import { huntable } from "../sim/game.ts";
import type { SimState } from "../sim/state.ts";

const NEAR = 8; // tiles

export type FightKind = "attack" | "dodge";

const NEAR_GAME = 4; // tiles

export const foeNear = (state: SimState): boolean => {
  const hero = state.actors[0];
  return !!hero && !hero.dead && state.entities.some((e) =>
    (e.kind === "predator" && Math.hypot(e.x - hero.x, e.y - hero.y) <= NEAR) ||
    (huntable(e) && Math.hypot(e.x - hero.x, e.y - hero.y) <= NEAR_GAME));
};

export function createFightButtons(root: HTMLElement, hooks: { state(): SimState; act(kind: FightKind, heavy?: boolean): void }) {
  const bar = document.createElement("div");
  bar.className = "fight-bar";
  bar.hidden = true;
  let heldSince: number | null = null;
  const hold = (): void => { heldSince ??= performance.now(); };
  const release = (): void => {
    if (heldSince === null) return;
    const heavy = performance.now() - heldSince >= HEAVY_HOLD_MS;
    heldSince = null;
    hooks.act("attack", heavy);
  };
  for (const [kind, label] of [["dodge", "Dodge"], ["attack", "Strike"]] as const) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = `fight-${kind}`;
    button.textContent = label;
    button.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      if (kind === "attack") hold();
      else hooks.act(kind);
    });
    if (kind === "attack") {
      button.addEventListener("pointerup", release);
      button.addEventListener("pointercancel", () => { heldSince = null; });
    }
    bar.append(button);
  }
  root.append(bar);
  window.addEventListener("keydown", (e) => {
    if ((e.code !== "KeyJ" && e.code !== "KeyK") || e.repeat) return;
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
    e.preventDefault();
    if (e.code === "KeyJ") hold();
    else hooks.act("dodge");
  });
  window.addEventListener("keyup", (e) => {
    if (e.code === "KeyJ") release();
  });
  window.addEventListener("blur", () => { heldSince = null; });
  return {
    update(): void {
      bar.hidden = !foeNear(hooks.state());
    },
  };
}
