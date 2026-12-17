// Escape HUD (S6-T1 part B): the signals/ship/mood status
// line, rescue-boat and raft-launch boarding panels, the end
// screen, and the character-creation sheet. Models in
// ui/escape-model.ts; this file only renders and sends
// commands through the HUD callbacks.

import {
  AGE_MAX, AGE_MIN, BACKGROUND_INFO, STAT_INFO, TRAIT_INFO, defaultSheet,
} from "../rules/character.ts";
import type { CharacterSheet } from "../rules/character.ts";
import type { Command } from "../sim/commands.ts";
import type { SimState } from "../sim/state.ts";
import { endModel, escapeModel, moodModel, sheetModel } from "./escape-model.ts";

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

// Status line + boarding panels. Selection is local UI state;
// boarding/launch commands carry the chosen ids to the sim,
// which re-validates everything (consent included).
export function createEscapePanel(
  heroId: () => number,
  onCommand: (command: Command) => void,
): EscapePanel {
  const root = el("div", "hud-escape");
  const status = el("div", "hud-escape-status");
  const panel = el("div", "hud-escape-panel");
  panel.hidden = true;
  root.append(status, panel);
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
    // Throttle: status/panel rebuild at most once a sim-second
    // unless the escape state itself changed (perf gate).
    const key = [Math.floor(state.step / 20), state.escape.signalDays.length,
      state.escape.rescue?.untilStep ?? 0, state.escape.over,
      state.entities.some((e) => e.kind === "raft")].join("|");
    if (key === lastKey) return;
    lastKey = key;
    const model = escapeModel(state);
    const mood = moodModel(state, hero);
    const fx = mood.effects.map((e) => e.label).join(", ");
    const text = `Signals ${model.signals}/${model.signalsNeeded} · ${model.shipText}` +
      ` · Mood ${mood.band} ${mood.value}${fx ? ` (${fx})` : ""}` +
      (model.raft ? ` · Raft hull ${model.raft.hull}, room ${model.raft.capacity}` : "") +
      ` · Milestones ${model.milestonesDone}/${model.milestonesTotal}`;
    if (status.textContent !== text) status.textContent = text;
    const sig = JSON.stringify([model.boat, model.launch,
      [...boatPick], [...raftPick], supplies, state.escape.over]);
    if (sig === signature) return;
    signature = sig;
    panel.replaceChildren();
    if (state.escape.over) { panel.hidden = true; return; }
    if (model.boat) {
      panel.hidden = false;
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

// Character creation sheet: name, age, background, stat
// allocation and traits against the point budget, live
// problem line. Start sends the sheet; Skip keeps defaults.
export function createCreationSheet(
  onDone: (sheet: CharacterSheet | null) => void,
): { element: HTMLElement; show(): void } {
  const root = el("div", "hud-create");
  root.hidden = true;
  const sheet = defaultSheet();
  function render(): void {
    const model = sheetModel(sheet);
    root.replaceChildren();
    const card = el("div", "hud-end-card hud-create-card");
    card.append(el("h2", "hud-end-title", "Who washes ashore?"));
    card.append(el("p", "hud-empty",
      "The new real-time game — saves from the old turn-based game don't carry over."));
    const name = el("input", "hud-seed");
    name.placeholder = "Name";
    name.value = sheet.name;
    name.setAttribute("aria-label", "Character name");
    name.addEventListener("input", () => { sheet.name = name.value; });
    const age = el("input", "hud-seed");
    age.type = "number";
    age.min = String(AGE_MIN);
    age.max = String(AGE_MAX);
    age.value = String(sheet.age);
    age.setAttribute("aria-label", "Age");
    age.addEventListener("change", () => {
      sheet.age = Math.min(AGE_MAX, Math.max(AGE_MIN, Number(age.value) || sheet.age));
      render();
    });
    const bg = el("select", "hud-seed");
    for (const [key, info] of Object.entries(BACKGROUND_INFO)) {
      const opt = el("option", "", `${info.name} — ${info.info}`);
      opt.value = key;
      opt.selected = sheet.background === key;
      bg.append(opt);
    }
    bg.addEventListener("change", () => { sheet.background = bg.value; });
    card.append(name, age, bg);
    card.append(el("p", "hud-empty",
      `Points left: ${model.pointsLeft} (a stat step up costs 2, down buys 2 back)`));
    for (const [key, info] of Object.entries(STAT_INFO)) {
      const k = key as keyof CharacterSheet["stats"];
      const row = el("div", "hud-row");
      row.append(el("span", "hud-row-main", `${info.name} ${sheet.stats[k]}`));
      const down = el("button", "hud-row-btn", "−");
      down.type = "button";
      down.disabled = sheet.stats[k] <= 1;
      down.addEventListener("click", () => { sheet.stats[k] -= 1; render(); });
      const up = el("button", "hud-row-btn", "+");
      up.type = "button";
      up.disabled = sheet.stats[k] >= 5;
      up.addEventListener("click", () => { sheet.stats[k] += 1; render(); });
      row.append(down, up);
      card.append(row);
    }
    for (const [key, info] of Object.entries(TRAIT_INFO)) {
      const row = el("div", "hud-row");
      const has = sheet.traits.includes(key);
      row.append(el("span", "hud-row-main",
        `${has ? "☑" : "☐"} ${info.name} — ${info.up}; ${info.down}`));
      const btn = el("button", "hud-row-btn", has ? "Drop" : "Take");
      btn.type = "button";
      btn.addEventListener("click", () => {
        sheet.traits = has
          ? sheet.traits.filter((t) => t !== key) : [...sheet.traits, key];
        render();
      });
      row.append(btn);
      card.append(row);
    }
    if (model.problem) card.append(el("p", "hud-empty", model.problem));
    const row = el("div", "hud-row");
    const start = el("button", "hud-row-btn", "Wash ashore");
    start.type = "button";
    start.disabled = model.problem !== null;
    start.addEventListener("click", () => { root.hidden = true; onDone({ ...sheet }); });
    const skip = el("button", "hud-row-btn", "Skip");
    skip.type = "button";
    skip.addEventListener("click", () => { root.hidden = true; onDone(null); });
    row.append(start, skip);
    card.append(row);
    root.append(card);
  }
  return {
    element: root,
    show(): void { root.hidden = false; render(); },
  };
}
