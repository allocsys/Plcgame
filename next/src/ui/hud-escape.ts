// Escape HUD (S6-T1 part B): rescue-boat and raft-launch boarding panels and the end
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

// Boarding panels. Selection is local UI state;
// boarding/launch commands carry the chosen ids to the sim,
// which re-validates everything (consent included).
export function createEscapePanel(
  heroId: () => number,
  onCommand: (command: Command) => void,
): EscapePanel {
  const root = el("div", "hud-escape");
  const panel = el("div", "hud-escape-panel");
  panel.hidden = true;
  root.append(panel);
  let signature = "";
  let boatPick = new Set<number>();
  let raftPick = new Set<number>();
  let supplies = 4;

  function candidateRow(
    c: { id: number; name: string; hero: boolean; here: boolean },
    pick: Set<number>, rebuild: () => void,
  ): HTMLElement {
    const row = el("div", "hud-row");
    const label = `${pick.has(c.id) ? "☑" : "☐"} ${c.name}${c.hero ? " (you)" : ""}` +
      (c.here ? "" : " — not here yet");
    row.append(el("span", "hud-row-main", label));
    const btn = el("button", "hud-row-btn", pick.has(c.id) ? "Stay" : "Board");
    btn.type = "button";
    btn.disabled = !c.here;
    btn.addEventListener("click", () => {
      if (pick.has(c.id)) pick.delete(c.id); else pick.add(c.id);
      signature = "";
      rebuild();
    });
    row.append(btn);
    return row;
  }

  let lastKey = "";
  function update(state: SimState): void {
    const hero = state.actors[0];
    if (!hero) return;
    // Throttle: panel rebuild at most once a sim-second
    // unless the escape state itself changed (perf gate).
    const key = [Math.floor(state.step / 20), state.escape.signalDays.length,
      state.escape.rescue?.untilStep ?? 0, state.escape.over,
      state.entities.some((e) => e.kind === "raft")].join("|");
    if (key === lastKey) return;
    lastKey = key;
    const model = escapeModel(state);
    const sig = JSON.stringify([model.boat, model.launch,
      [...boatPick], [...raftPick], supplies, state.escape.over]);
    if (sig === signature) return;
    signature = sig;
    panel.replaceChildren();
    if (state.escape.over) { panel.hidden = true; return; }
    if (model.boat) {
      panel.hidden = false;
      if (state.heroAuto) {
        panel.append(el("p", "hud-row-sub",
          "He asks the voice. If you stay silent, the boat leaves without him."));
      }
      panel.append(el("p", "hud-empty",
        `The rescue boat waits (${model.boat.ticksLeft}h, room for ${model.boat.room}). Who boards?`));
      for (const c of model.boat.candidates) {
        panel.append(candidateRow(c, boatPick, () => update(state)));
      }
      const row = el("div", "hud-row");
      const board = el("button", "hud-row-btn", "Board the boat");
      board.type = "button";
      board.disabled = boatPick.size === 0 || boatPick.size > model.boat.room;
      board.addEventListener("click", () =>
        onCommand({ kind: "boardRescue", actor: heroId(), boarded: [...boatPick] }));
      const wave = el("button", "hud-row-btn", "Wave it off");
      wave.type = "button";
      wave.addEventListener("click", () =>
        onCommand({ kind: "dismissRescue", actor: heroId() }));
      row.append(board, wave);
      panel.append(row);
      return;
    }
    if (model.launch && model.launch.candidates.some((c) => c.here)) {
      panel.hidden = false;
      if (state.heroAuto) {
        panel.append(el("p", "hud-row-sub",
          "He asks the voice who sails. He will not launch on his own."));
      }
      panel.append(el("p", "hud-empty",
        `Raft ready: room ${model.launch.capacity}, odds ~${Math.round(model.launch.odds * 100)}% ` +
        `(lost at sea ~${Math.round(model.launch.lostOdds * 100)}% if she fails), ` +
        `${model.launch.supplies} supplies aboard. Who sails?`));
      for (const c of model.launch.candidates) {
        panel.append(candidateRow(c, raftPick, () => update(state)));
      }
      const row = el("div", "hud-row");
      const sup = el("button", "hud-row-btn", `Supplies: ${supplies} of each`);
      sup.type = "button";
      sup.addEventListener("click", () => {
        supplies = supplies === 4 ? 2 : supplies === 2 ? 0 : 4;
        signature = "";
        update(state);
      });
      const launch = el("button", "hud-row-btn", "Launch the raft");
      launch.type = "button";
      launch.disabled = raftPick.size === 0 || raftPick.size > model.launch.capacity;
      launch.addEventListener("click", () => onCommand({
        kind: "launchRaft", actor: heroId(),
        boarded: [...raftPick], supplies,
      }));
      row.append(sup, launch);
      panel.append(row);
      return;
    }
    panel.hidden = true;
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
