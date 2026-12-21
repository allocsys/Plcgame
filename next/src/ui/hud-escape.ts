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
  update(state: SimState): void;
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
  function update(state: SimState): void {
    if (!state.actors[0]) return;
    // Throttle: look again at most once a sim-second (perf gate).
    const key = [Math.floor(state.step / 20), state.trip?.atForge,
      state.entities.some((e) => e.kind === "raft")].join("|");
    if (key === lastKey) return;
    lastKey = key;
    const launch = escapeModel(state).launch;
    const sig = JSON.stringify(launch);
    if (sig === signature) return;
    signature = sig;
    panel.replaceChildren();
    panel.hidden = !launch;
    if (!launch) return;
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
