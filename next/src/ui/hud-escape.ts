// Escape HUD (S6-T1 part B): the barge panel and the end
// screen (the character-creation sheet moved to hud-character.ts). Models in
// ui/escape-model.ts; this file only renders and sends
// commands through the HUD callbacks.

import type { Command } from "../sim/commands.ts";
import type { SimState } from "../sim/state.ts";
import { endModel, escapeModel } from "./escape-model.ts";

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
    const key = [Math.floor(state.step / 20), state.escape.over, state.trip?.atForge,
      state.entities.some((e) => e.kind === "raft")].join("|");
    if (key === lastKey) return;
    lastKey = key;
    const launch = state.escape.over ? null : escapeModel(state).launch;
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

// End screen overlay: shown once the tale is over, with the
// ending lines and a new-game button (creation sheet follows
// on the fresh island).
export function createEndScreen(onNewGame: () => void): {
  element: HTMLElement; update(state: SimState): void;
} {
  const root = el("div", "hud-end");
  root.hidden = true;
  let shownFor = "";
  function update(state: SimState): void {
    const model = endModel(state);
    if (!model) { root.hidden = true; shownFor = ""; return; }
    const key = `${model.via}:${model.day}:${model.title}`;
    if (key === shownFor) return;
    shownFor = key;
    root.replaceChildren();
    const card = el("div", "hud-end-card");
    card.append(el("h2", "hud-end-title", model.title));
    for (const line of model.lines) card.append(el("p", "hud-end-line", line));
    const btn = el("button", "hud-row-btn hud-end-new", "New game");
    btn.type = "button";
    btn.addEventListener("click", onNewGame);
    card.append(btn);
    root.append(card);
    root.hidden = false;
  }
  return { element: root, update };
}
