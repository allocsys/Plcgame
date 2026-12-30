// Escape HUD (S6-T1 part B): the barge panel
// (the character-creation sheet moved to hud-character.ts). Models in
// ui/escape-model.ts; this file only renders and sends
// commands through the HUD callbacks.

import type { Command } from "../sim/commands.ts";
import type { SimState } from "../sim/state.ts";
import { escapeModel } from "./escape-model.ts";

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K, className: string, text?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

export interface EscapePanel {
  element: HTMLElement;
  // True while the launch condition holds, even when suppressed
  // by another panel (panels replace, never stack: hud.ts).
  update(state: SimState, suppressed?: boolean): boolean;
}

// The barge panel: shown while the host stands at the barge.
export function createEscapePanel(
  heroId: () => number,
  onCommand: (command: Command) => void,
): EscapePanel {
  const root = el("div", "hud-escape");
  const panel = el("div", "hud-escape-panel");
  panel.hidden = true;
  root.append(panel);
  let signature = "";
  let lastKey = "";
  let present = false;
  function update(state: SimState, suppressed = false): boolean {
    if (!state.actors[0]) { present = false; panel.hidden = true; return false; }
    // Throttle: look again at most once a sim-second (perf gate);
    // suppression still applies on every call.
    const key = [Math.floor(state.step / 20), state.trip?.atForge,
      state.entities.some((e) => e.kind === "raft")].join("|");
    if (key !== lastKey) {
      lastKey = key;
      const launch = escapeModel(state).launch;
      const sig = JSON.stringify(launch);
      if (sig !== signature) {
        signature = sig;
        present = launch !== null;
        const scrollTop = panel.scrollTop;
        panel.replaceChildren();
        if (launch) render(launch);
        panel.scrollTop = scrollTop;
      }
    }
    panel.hidden = !present || suppressed;
    return present;
  }
  function render(launch: NonNullable<
    ReturnType<typeof escapeModel>["launch"]>): void {
    panel.append(el("p", "hud-empty",
      `Barge ready: odds ~${Math.round(launch.odds * 100)}%, ${launch.supplies} supplies to pack. ` +
      "The whole household goes. A bad crossing costs cargo and health."));
    const row = el("div", "hud-row");
    const go = el("button", "hud-row-btn", launch.home ? "Sail home" : "Sail upriver");
    go.type = "button";
    go.addEventListener("click", () => onCommand({ kind: "launchRaft", actor: heroId() }));
    row.append(go);
    panel.append(row);
  }
  return { element: root, update };
}
