// Party strip (left edge) and full party sheet (plan.md Slice 4,
// S4-T4): avatar initial with colour progress ring, need warning
// dot and stance on the strip -- tap opens the sheet. The sheet
// (todo #24, variant C) puts conduct and any crisis on top, then the
// shared icon rail: one avatar tab per companion (red ring when a
// need is low) and an All tab. The focused companion shows one card
// with need bars, bond/respect/mood, task and queue, stance and
// delegate buttons, dialogue proposals, counter acceptance and
// dismiss; All holds the ration policy and the group orders.
// Newcomer, castaways and the dog keep their sections below. DOM
// only; every button issues a sim command and the world never pauses
// (sheet <= 55dvh in CSS).

import { RATIONS, RATION_LABELS } from "../rules/conduct.ts";
import type { Command } from "../sim/commands.ts";
import type { SimState } from "../sim/state.ts";
import { dogModel } from "./model.ts";
import { createRail } from "./hud-rail.ts";
import type { RailTab } from "./hud-rail.ts";
import {
  candidateModel, companionSheetModel, newcomerModel, partyModel, partySheetModel,
} from "./party-model.ts";
import type { CompanionSheet } from "./party-model.ts";

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K, className: string, text?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

// Companions whose "why" line is open (tapped on their job line).
const explained = new Set<number>();

const STANCE_LABEL: Record<string, string> = {
  follow: "Follow", work: "Work", guard: "Guard",
};

// Which rail tab the sheet shows: a companion id, "all", or null for
// the default (the first companion).
export interface PartyView {
  focus: number | "all" | null;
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
    candidateModel(state), newcomerModel(state), dogModel(state),
    hero ? Object.values(hero.inv).reduce((n, c) => n + c, 0) : 0,
    hero?.water.clean ?? 0,
  ]);
}

function buttonRow(buttons: HTMLButtonElement[]): HTMLElement {
  const row = el("div", "hud-party-buttons");
  row.append(...buttons);
  return row;
}

// The tab that is lit: the asked-for companion if still in the
// party, "all" if asked, else the first companion.
function effectiveFocus(
  view: PartyView, companions: CompanionSheet[],
): number | "all" {
  if (view.focus === "all") return "all";
  if (view.focus !== null && companions.some((row) => row.id === view.focus)) {
    return view.focus;
  }
  return companions[0]?.id ?? "all";
}

function companionCard(
  row: CompanionSheet,
  onCommand: (command: Command) => void,
  rowButton: RowButton,
): HTMLElement {
  const card = el("div", "hud-party-card");
  const head = el("div", "hud-party-card-head");
  const avatar = el("span", "hud-party-avatar", row.initial);
  avatar.style.borderColor = row.colour;
  const title = el("span", "hud-row-main", row.name);
  title.append(el("span", "hud-row-sub", row.detail));
  title.append(el("span", "hud-row-sub", row.stats));
  head.append(avatar, title);
  card.append(head);
  const bars = el("div", "hud-party-bars");
  for (const bar of row.bars) {
    const line = el("div", "hud-party-bar");
    line.dataset.state = bar.state;
    const track = el("span", "hud-party-bar-track");
    const fill = el("span", "hud-party-bar-fill");
    fill.style.width = `${Math.round(bar.value)}%`;
    track.append(fill);
    line.append(el("span", "hud-party-bar-label", bar.label), track);
    bars.append(line);
  }
  card.append(bars);
  card.append(el("p", "hud-party-rel",
    `Bond ${row.bond} · Respect ${row.respect} · Grievance ${row.grievance} · Mood ${row.mood}`));
  const chips = el("p", "hud-party-chips");
  chips.append(el("span", "hud-chip hud-chip-role", row.role),
    ...row.traits.map((trait) => el("span", "hud-chip", trait)));
  card.append(chips);
  const doing = el("button", "hud-party-doing-line",
    `${STANCE_LABEL[row.stance] ?? row.stance} — ${row.doing}` +
    (row.queue.length ? ` · queued: ${row.queue.join(", ")}` : ""));
  doing.type = "button";
  const why = el("p", "hud-party-why", row.why);
  why.hidden = !explained.has(row.id);
  doing.addEventListener("click", () => {
    if (explained.has(row.id)) explained.delete(row.id); else explained.add(row.id);
    why.hidden = !explained.has(row.id);
  });
  card.append(doing, why);
  if (row.reaction) card.append(el("p", "hud-party-reaction", row.reaction));
  if (row.dead) return card;
  if (row.counter) {
    card.append(buttonRow([rowButton(`Accept counter: ${row.counter}`,
      () => onCommand({ kind: "acceptCounter", actor: row.id }))]));
  }
  card.append(buttonRow([
    ...(["follow", "work", "guard"] as const).map((stance) => {
      const button = rowButton(STANCE_LABEL[stance] as string,
        () => onCommand({ kind: "stance", actor: row.id, stance }),
        row.stance === stance);
      if (row.stance === stance) button.classList.add("hud-selected");
      return button;
    }),
    rowButton("Split", () => onCommand({ kind: "split", actor: row.id })),
  ]));
  const trips = row.scout.out
    ? [rowButton("Call back", () => onCommand({ kind: "stop", actor: row.id }))]
    : row.scout.sites.map((site) => rowButton(site.label,
      () => onCommand({ kind: "delegate", actor: row.id, action: "search", target: site.id })));
  if (trips.length) card.append(buttonRow(trips));
  const at = row.whisper;
  if (at) { // a carrier hears the voice: a thought goes straight to him
    card.append(buttonRow([
      rowButton("Whisper: come here", () =>
        onCommand({ kind: "nudge", actor: row.id, nudge: "go", x: at.x, y: at.y })),
      rowButton("Whisper: rest", () => onCommand({ kind: "nudge", actor: row.id, nudge: "sleep" })),
      rowButton("Hush", () => onCommand({ kind: "nudge", actor: row.id, nudge: "hush" })),
    ]));
  }
  card.append(buttonRow([
    rowButton("Chop", () =>
      onCommand({ kind: "delegate", actor: row.id, action: "chop" })),
    rowButton("Forage", () =>
      onCommand({ kind: "delegate", actor: row.id, action: "forage" })),
    rowButton("Queue fish", () =>
      onCommand({ kind: "delegate", actor: row.id, action: "fish", queue: true })),
    rowButton("Hunt", () =>
      onCommand({ kind: "delegate", actor: row.id, action: "hunt" })),
  ]));
  const dismiss = rowButton("Dismiss", () => {
    if (dismiss.dataset.armed) {
      onCommand({ kind: "dismiss", actor: row.id });
    } else {
      dismiss.dataset.armed = "1";
      dismiss.textContent = "Send them away?";
    }
  });
  card.append(buttonRow([
    rowButton("Share food", () =>
      onCommand({ kind: "propose", actor: row.id, proposal: "feed" })),
    rowButton("Ask to share", () =>
      onCommand({ kind: "propose", actor: row.id, proposal: "share" })),
    rowButton("Ask to rest", () =>
      onCommand({ kind: "propose", actor: row.id, proposal: "rest" })),
    dismiss,
  ]));
  return card;
}

// The All tab: ration policy and the orders for everyone at once.
function allPanel(
  ration: string,
  asksVoice: boolean,
  heroId: () => number,
  onCommand: (command: Command) => void,
  rowButton: RowButton,
): HTMLElement {
  const panel = el("div", "hud-party-card");
  const rationRow = el("div", "hud-row hud-party-row");
  const rationMain = el("span", "hud-row-main", "Rations");
  if (asksVoice) {
    rationMain.append(el("span", "hud-row-sub",
      "He asks the voice how to share. Stay silent and he keeps the last policy."));
  }
  rationRow.append(rationMain);
  rationRow.append(buttonRow(RATIONS.map((policy) => {
    const button = rowButton(RATION_LABELS[policy],
      () => onCommand({ kind: "ration", actor: heroId(), policy }),
      ration === policy);
    if (ration === policy) button.classList.add("hud-selected");
    return button;
  })));
  panel.append(rationRow);
  const group = el("div", "hud-row hud-party-row");
  group.append(el("span", "hud-row-main", "Everyone"));
  group.append(buttonRow([
    rowButton("Chop together",
      () => onCommand({ kind: "delegateAll", actor: heroId(), action: "chop" })),
    rowButton("Forage together",
      () => onCommand({ kind: "delegateAll", actor: heroId(), action: "forage" })),
  ]));
  panel.append(group);
  return panel;
}

export function renderPartySheet(
  body: HTMLElement,
  state: SimState,
  heroId: () => number,
  onCommand: (command: Command) => void,
  rowButton: RowButton,
  view: PartyView,
  onFocus: (focus: number | "all") => void,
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
    const focus = effectiveFocus(view, companions);
    const tabs: RailTab[] = companions.map((row) => ({
      id: String(row.id),
      label: row.name.length > 7 ? `${row.name.slice(0, 6)}.` : row.name,
      glyph: row.initial,
      alert: row.bars.some((bar) => bar.state !== "ok"),
    }));
    tabs.push({ id: "all", label: "All", glyph: "\u{1F465}" });
    const rail = createRail(tabs, String(focus),
      (id) => onFocus(id === "all" ? "all" : Number(id)));
    const main = el("div", "hud-split-main");
    const shown = focus === "all" ? null : companions.find((row) => row.id === focus);
    if (shown) main.append(companionCard(shown, onCommand, rowButton));
    else {
      main.append(allPanel(sheet.ration, !!state.heroAuto, heroId, onCommand, rowButton));
    }
    const split = el("div", "hud-split");
    split.append(rail, main);
    body.append(split);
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
      "Castaways who washed up with you. Invite up to two to join the party."));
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
  if (!companions.length && !newcomer && !candidates.length && !dog) {
    body.append(el("p", "hud-empty", "Just you, for now."));
  }
}
