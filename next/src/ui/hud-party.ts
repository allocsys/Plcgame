// Party strip (left edge) and full party sheet (plan.md Slice 4,
// S4-T4): avatar initial with colour progress ring, need warning
// dot and stance on the strip -- tap opens the sheet. The sheet puts
// conduct and any crisis on top, then the roster (hud-party-roster.ts:
// one row per companion, one open at a time, plus an Everyone row for
// rations and group orders). Newcomer, castaways and the dog keep
// their sections below. DOM only; every button issues a sim command
// and the world never pauses (sheet <= 72dvh in CSS).

import type { Command } from "../sim/commands.ts";
import type { SimState } from "../sim/state.ts";
import { dogModel } from "./model.ts";
import { dogModel as errandModel } from "./dog-model.ts";
import { renderDogModel } from "./hud-voice-dog.ts";
import { STANCE_LABEL, renderRoster } from "./hud-party-roster.ts";
import type { PartyFocus, PartyView } from "./hud-party-roster.ts";
import {
  candidateModel, companionSheetModel, newcomerModel, partyModel, partySheetModel,
} from "./party-model.ts";

export type { PartyFocus, PartyView } from "./hud-party-roster.ts";

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K, className: string, text?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

export function partyStripSignature(state: SimState): string {
  return JSON.stringify(partyModel(state).map((row) => [
    row.id, row.name, row.role, row.stance, row.doing, row.queueCount,
    Math.round(row.worstNeed / 10), row.warning, row.dead,
    row.progress === null ? null : Math.round(row.progress * 10),
  ]));
}

// A companion has a low need: the Party tab shows a red dot.
export function partyAlert(state: SimState): boolean {
  return partyModel(state).some((row) => row.warning && !row.dead);
}

// One chip per companion; the whole chip is the tap target that
// opens the party sheet.
export function renderPartyStrip(
  root: HTMLElement, state: SimState, onTap: () => void,
): void {
  const rows = partyModel(state);
  root.replaceChildren();
  root.hidden = rows.length === 0;
  for (const row of rows) {
    const chip = el("button", "hud-party-chip");
    chip.type = "button";
    chip.dataset.state = row.dead ? "dead" : row.warning ? "low" : "ok";
    chip.setAttribute("aria-label", `${row.name}, ${row.stance}, ${row.doing}`);
    chip.addEventListener("click", onTap);
    const avatar = el("span", "hud-party-avatar", row.initial);
    avatar.style.borderColor = row.colour;
    if (row.progress !== null) {
      avatar.style.background =
        `conic-gradient(${row.colour} ${Math.round(row.progress * 360)}deg, ` +
        "rgba(10,18,14,0.85) 0deg)";
    }
    if (row.warning) avatar.append(el("span", "hud-party-dot"));
    const main = el("span", "hud-party-main");
    const head = el("span", "hud-party-head");
    head.append(
      el("span", "hud-party-name", row.name),
      el("span", "hud-party-role", row.role),
      el("span", "hud-party-stance", STANCE_LABEL[row.stance] ?? row.stance),
    );
    main.append(head, el("span", "hud-party-doing",
      row.doing + (row.queueCount ? ` · ${row.queueCount} queued` : "")));
    chip.append(avatar, el("span", "hud-party-tag", row.name), main);
    root.append(chip);
  }
}

type RowButton = (label: string, onClick: () => void, disabled?: boolean) => HTMLButtonElement;

export function partySheetSignature(state: SimState): string {
  const hero = state.actors[0];
  // Need bars bucketed to 5s so draining needs do not rebuild the
  // whole sheet several times a second (frame budget, S4-T5).
  const companions = companionSheetModel(state).map((row) => ({
    ...row,
    bars: row.bars.map((bar) => [bar.label, Math.round(bar.value / 5), bar.state]),
  }));
  return JSON.stringify([
    partySheetModel(state), companions,
    candidateModel(state), newcomerModel(state), dogModel(state), errandModel(state),
    hero ? Object.values(hero.inv).reduce((n, c) => n + c, 0) : 0,
    hero?.water.clean ?? 0,
  ]);
}

function buttonRow(buttons: HTMLButtonElement[]): HTMLElement {
  const row = el("div", "hud-party-buttons");
  row.append(...buttons);
  return row;
}

export function renderPartySheet(
  body: HTMLElement,
  state: SimState,
  heroId: () => number,
  onCommand: (command: Command) => void,
  rowButton: RowButton,
  view: PartyView,
  onFocus: (focus: PartyFocus) => void,
): void {
  const hero = state.actors[0];
  const sheet = partySheetModel(state);
  const companions = companionSheetModel(state);
  if (hero?.dead && companions.every((row) => row.dead)) {
    body.append(el("p", "hud-empty", "The party is gone. Start a new game from Menu."));
  }
  if (companions.length || sheet.crisis) {
    body.append(el("p", "hud-party-conduct",
      `${sheet.conductLine} Your mood: ${sheet.heroMood}.`));
  }
  if (sheet.crisis) {
    const box = el("div", "hud-party-crisis");
    if (state.heroAuto) {
      box.append(el("p", "hud-row-sub",
        "He turns inward and asks the voice. Stay silent and he decides himself."));
    }
    box.append(el("p", "hud-party-crisis-text", sheet.crisis.text));
    box.append(buttonRow([
      rowButton("Confront", () =>
        onCommand({ kind: "crisis", actor: heroId(), choice: "confront" })),
      rowButton("Share supplies", () =>
        onCommand({ kind: "crisis", actor: heroId(), choice: "share" })),
      rowButton("Let go", () =>
        onCommand({ kind: "crisis", actor: heroId(), choice: "letGo" })),
    ]));
    body.append(box);
  }
  if (companions.length) {
    renderRoster({
      body, companions, ration: sheet.ration, rationLabel: sheet.rationLabel,
      asksVoice: !!state.heroAuto, heroId, onCommand, rowButton, view, onFocus,
    });
  }
  if (sheet.deserted.length) {
    body.append(el("p", "hud-empty",
      `${sheet.deserted.join(" and ")} left the party. Better leadership may bring them back.`));
  }
  const newcomer = newcomerModel(state);
  if (newcomer) {
    const div = el("div", "hud-row hud-party-row");
    const main = el("span", "hud-row-main", newcomer.name);
    main.append(el("span", "hud-row-sub", newcomer.detail));
    div.append(main);
    div.append(buttonRow([
      rowButton("Invite", () => onCommand({ kind: "invite", actor: heroId() })),
      rowButton("Turn away", () => onCommand({ kind: "dismissNewcomer", actor: heroId() })),
    ]));
    body.append(div);
  }
  const candidates = candidateModel(state);
  if (candidates.length && candidates.some((c) => !c.joined)) {
    body.append(el("p", "hud-empty",
      "People who have come to the village. Invite up to two to join the party."));
    for (const candidate of candidates) {
      const div = el("div", "hud-row hud-party-row");
      const main = el("span", "hud-row-main", candidate.name);
      main.append(el("span", "hud-row-sub", candidate.detail));
      div.append(main, rowButton(candidate.joined ? "Joined" : "Invite",
        () => onCommand({ kind: "recruit", actor: heroId(), candidate: candidate.index }),
        !candidate.canInvite));
      body.append(div);
    }
  }
  const dog = dogModel(state);
  if (dog) {
    body.append(el("p", "hud-empty", dog));
    const dogEnt = state.entities.find((e) => e.kind === "dog");
    if (dogEnt && state.dog.state !== "gone" && state.dog.state !== "dead") {
      const div = el("div", "hud-row");
      div.append(rowButton("Feed the dog", () => onCommand(
        { kind: "interact", actor: heroId(), target: dogEnt.id, action: "feeddog" })));
      if (state.dog.state === "tamed") {
        div.append(rowButton(state.dog.following ? "Stay" : "Follow", () => onCommand(
          { kind: "interact", actor: heroId(), target: dogEnt.id,
            action: state.dog.following ? "dogstay" : "dogfollow" })));
      }
      body.append(div);
    }
  }
  const errand = errandModel(state);
  if (state.newPlay && errand.visible) renderDogModel(body, errand, onCommand, rowButton);
  if (!companions.length && !newcomer && !candidates.length && !dog) {
    body.append(el("p", "hud-empty", "Just you, for now."));
  }
}
