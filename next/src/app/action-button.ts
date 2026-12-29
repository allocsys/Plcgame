// The main button of direct control (plan.md section 4): names what it
// will do, rings the target, and repeats while held.
import type { Point } from "../render/iso.ts";
import { toScreen } from "../render/iso.ts";
import { up } from "../render/paint.ts";
import type { FrameInfo } from "../render/renderer.ts";
import type { SimState } from "../sim/state.ts";
import { screenDistortion } from "../render/comfort.ts";
import { pickTarget, targetIds, type Target } from "./target.ts";

export interface ActionButtonHooks {
  state(): SimState;
  act(target: Target): void;
  refuse(reason: string): void;
}

// What the daimon writes over the true label (which stays faint beneath; the
// button still does the true thing).
const ITS_WORDS = ["Rest. Let me.", "Leave it", "Not for you", "Come away"];

// A press this close to the end of an action waits for it (plan.md 4).
const QUEUE_STEPS = 20;
const endingSoon = (state: SimState): boolean => {
  const action = state.actors[0]?.action;
  return !!action && action.totalSteps - action.progressSteps <= QUEUE_STEPS;
};

export function createActionButton(root: HTMLElement, hooks: ActionButtonHooks) {
  const button = document.createElement("button");
  const ring = document.createElement("div");
  button.className = "main-action";
  button.type = "button";
  ring.className = "target-ring";
  button.hidden = ring.hidden = true;
  root.append(ring, button);
  let target: Target | null = null;
  let tapped: number | null = null;
  let held = false;
  let queued = false;

  const press = (): void => {
    if (!target) return;
    if (target.reason) hooks.refuse(target.reason);
    else if (endingSoon(hooks.state())) queued = true;
    else hooks.act(target);
  };
  const release = (): void => { held = false; };
  button.addEventListener("pointerdown", (e) => {
    e.preventDefault();
    held = true;
    press();
  });
  for (const type of ["pointerup", "pointercancel", "pointerleave"]) button.addEventListener(type, release);
  window.addEventListener("keydown", (e) => {
    if (e.code !== "Space" || e.repeat) return;
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
    e.preventDefault();
    held = true;
    press();
  });
  window.addEventListener("keyup", (e) => { if (e.code === "Space") release(); });
  window.addEventListener("blur", release);

  return {
    tap(entityId: number): void { tapped = entityId; },
    next(): void {
      const ids = targetIds(hooks.state());
      tapped = ids[(ids.indexOf(target?.id ?? -1) + 1) % ids.length] ?? null;
    },
    // Once a frame: the camera moves, so the ring does too.
    update(frame: FrameInfo): void {
      const state = hooks.state();
      const hero = state.actors[0];
      target = pickTarget(state, tapped);
      // Nothing beside him: the main button sleeps on bare ground
      // (plan.md section 5, sleep on bed or ground). Id -1 is the
      // ground; main.ts turns it into the sleep order.
      if (!target && hero && !hero.dead && !hero.asleep) {
        target = { id: -1, action: "sleep", label: "Sleep on the ground", reason: null };
      }
      const entity = state.entities.find((e) => e.id === target?.id);
      button.hidden = !target;
      ring.hidden = !target || !entity;
      if (!target || !hero) return;
      const text = target.reason ? `${target.label}: ${target.reason}` : target.label;
      const lie = screenDistortion(state) === "words" ? ITS_WORDS[state.daimon!.slip!.start % ITS_WORDS.length]! : null;
      if (button.textContent !== (lie ?? text)) button.textContent = lie ?? text;
      if (lie) button.dataset.true = text;
      else delete button.dataset.true;
      button.classList.toggle("blocked", target.reason !== null);
      if (entity) {
        const p: Point = toScreen(frame.view, entity.x, entity.y);
        const lift = up(state.world.tiles, Math.floor(entity.x), Math.floor(entity.y));
        ring.style.left = `${p.x * frame.cam.zoom + frame.cam.tx}px`;
        ring.style.top = `${(p.y - lift) * frame.cam.zoom + frame.cam.ty}px`;
      }
      // Held: start the next one once he is idle. Ground sleep is
      // one press only; holding must not re-order it.
      if ((held || queued) && target.id >= 0 && !hero.order && !hero.action && !target.reason) {
        queued = false;
        hooks.act(target);
      }
    },
  };
}
