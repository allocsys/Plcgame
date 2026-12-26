// The daimon on screen (plan.md sections 7 and 9): one button that shows only
// with an offer or a slip (tap or Q accepts, hold or R resists), a creeping
// frame for its hold, a pulse for strain. No numbers.
import { OFFER_RING } from "../rules/daimon.ts";
import type { AudioAdapter, HapticsAdapter } from "../platform/types.ts";
import type { Command } from "../sim/commands.ts";
import type { SimState } from "../sim/state.ts";

export interface DaimonHooks {
  state(): SimState;
  send(command: Command): void;
  audio: AudioAdapter;
  haptics: HapticsAdapter;
}

export function createDaimonPanel(root: HTMLElement, hooks: DaimonHooks) {
  const edge = document.createElement("div");
  const strain = document.createElement("div");
  const button = document.createElement("button");
  edge.className = "daimon-edge";
  strain.className = "daimon-strain";
  button.className = "daimon-button";
  button.type = "button";
  button.hidden = true;
  root.append(edge, strain, button);
  let held = false;
  let seen = "";
  let shown = "";

  const actor = (): number => hooks.state().actors[0]!.id;
  const resist = (on: boolean): void => {
    if (held === on) return;
    held = on;
    hooks.send({ kind: "resist", actor: actor(), held: on });
  };
  const press = (): void => {
    const daimon = hooks.state().daimon;
    if (daimon?.slip) resist(true);
    else if (daimon?.offer) {
      hooks.send({ kind: "accept", actor: actor() });
      hooks.haptics.tap();
    }
  };
  button.addEventListener("pointerdown", (e) => {
    e.preventDefault();
    button.setPointerCapture(e.pointerId);
    press();
  });
  for (const type of ["pointerup", "pointercancel"]) button.addEventListener(type, () => resist(false));
  window.addEventListener("keydown", (e) => {
    if ((e.code !== "KeyQ" && e.code !== "KeyR") || e.repeat || e.ctrlKey || e.metaKey) return;
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
    const daimon = hooks.state().daimon;
    if (e.code === "KeyQ" ? !daimon?.offer || !!daimon.slip : !daimon?.slip) return;
    e.preventDefault();
    press();
  });
  window.addEventListener("keyup", (e) => { if (e.code === "KeyR") resist(false); });
  window.addEventListener("blur", () => resist(false));

  // A new offer or slip is announced once, by sound and touch.
  const announce = (key: string, sound: string, ms: number): void => {
    if (key === seen) return;
    seen = key;
    if (!key) return;
    void hooks.audio.play(sound);
    hooks.haptics.buzz(ms);
  };

  return {
    update(): void {
      const state = hooks.state();
      const daimon = state.daimon;
      const hero = state.actors[0];
      const slip = daimon?.slip;
      const offer = slip ? undefined : daimon?.offer;
      edge.style.opacity = String(Math.max(0, ((daimon?.hold ?? 0) - 25) / 75));
      edge.classList.toggle("warning", !!slip);
      strain.hidden = !daimon || !hero || hero.mind.strain < 60;
      if (slip) announce(`slip ${slip.start}`, "danger", 200);
      else announce(offer ? `offer ${offer.until}` : "", "notice", 40);
      if (!slip) held = false; // the sim has already let go
      button.hidden = !slip && !offer;
      if (button.hidden) return;
      const label = slip ? "Hold to resist" : offer!.kind === "strength" ? "Take its strength" : "Take its sight";
      if (label !== shown) button.textContent = shown = label;
      const share = slip ? slip.ring : Math.max(0, (offer!.until - state.step) / OFFER_RING);
      button.style.setProperty("--ring", `${Math.round(share * 360)}deg`);
    },
  };
}
