// Phone HUD (plan.md 12.15, S2-T6): the world fills the screen and
// this sits on top of it. Top day/clock/weather line with a speed
// mark while time runs fast, compact need bars below, the current
// action with its progress ring and a stop button above the bottom
// bar, short messages there too, and Bag/Craft/Party/Journal/Menu in
// thumb reach. Sheets slide up over at most 55% of the height and
// close with a swipe; the world keeps running behind them -- opening
// a sheet issues no command and pauses nothing (plan.md 2.3).
//
// The app calls update() a few times a second and pushEvents() as
// events land; DOM is written only when the rendered text changes,
// and an open sheet rebuilds only when its model signature changes,
// so a finger mid-tap never loses its button.
import type { DirectorConfig } from "../director/config.ts";
import type { Command } from "../sim/commands.ts";
import type { SimEvent } from "../sim/events.ts";
import type { SimState } from "../sim/state.ts";
import {
  actionModel, bagModel, clockModel, craftModel, eventMessage,
  journalModel, needBars, pushMessage, visibleMessages,
} from "./model.ts";
import { renderAiSettings, renderJournal, statusLines } from "./hud-director.ts";
import { tagFeed } from "./feed-tag.ts";
import { createToasts } from "./hud-toast.ts";
import {
  partySheetSignature, partyStripSignature, renderPartySheet, renderPartyStrip,
} from "./hud-party.ts";
import type { PartyView } from "./hud-party.ts";
import { createCreationSheet, createEndScreen, createEscapePanel } from "./hud-escape.ts";
import { createWheel } from "./hud-wheel.ts";
import { createVitals } from "./hud-vitals.ts";
import { createMindGauge } from "./hud-mind.ts";
import { createDiscoveryPanel } from "./hud-discovery.ts";
import { createAdriftPanel } from "./hud-adrift.ts";
import { renderCraftSheet } from "./hud-craft.ts";
import { renderBagSheet } from "./hud-bag.ts";
import type { BagGroup } from "./model.ts";
import type { CraftGroup } from "./craft-model.ts";
import type { Wheel } from "./wheel-model.ts";
import type { CharacterSheet } from "../rules/character.ts";
import "./hud.css";
import "./hud-rail.css";
import "./hud-bag.css";
import "./hud-mind.css";
import "./hud-adrift.css";

export type SheetName = "bag" | "craft" | "party" | "journal" | "menu";

export interface HudCallbacks {
  onCommand(command: Command): void;
  onNewGame(seed: number | null): void;
  // The run New game replaced (#267): Menu offers a swap back while one is stored.
  backupAvailable?(): boolean;
  onRestore?(): void;
  // Sound mute toggle in the Menu (#270).
  soundMuted?(): boolean;
  onMute?(muted: boolean): void;
  // Story director settings + free-form say (S5-T3).
  directorConfig(): DirectorConfig;
  onDirectorConfig(config: DirectorConfig): void;
  onSay(text: string): void;
  // Character creation (S6-T1 part B): sheet or null for skip.
  onCreateCharacter(sheet: CharacterSheet | null): void;
}

export interface Hud {
  update(state: SimState, timeScale: number): void;
  pushEvents(events: SimEvent[]): void;
  notice(text: string): void;
  openSheet(name: SheetName | null): void;
  // The radial action wheel (todo #7): opens at a viewport point.
  openWheel(wheel: Wheel, point: { x: number; y: number }): void;
  closeWheel(): void;
  showCreation(): void;
  readonly sheet: SheetName | null;
  // True while a sheet or the wheel is open: hero autonomy waits.
  readonly menuOpen: boolean;
}

const SHEETS: { name: SheetName; label: string }[] = [
  { name: "bag", label: "Bag" },
  { name: "craft", label: "Craft" },
  { name: "party", label: "Party" },
  { name: "journal", label: "Journal" },
  { name: "menu", label: "Menu" },
];

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className: string,
  text?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

const RING_R = 13;
const RING_C = 2 * Math.PI * RING_R;

export function createHud(root: HTMLElement, heroId: () => number, cb: HudCallbacks): Hud {
  root.replaceChildren();
  let feed: string[] = [];
  let sheet: SheetName | null = null;
  let sheetSignature = "";
  let menuNonce = 0;
  const craftView: { tab: CraftGroup } = { tab: "camp" };
  const bagView: { tab: BagGroup } = { tab: "food" };
  const partyView: PartyView = { focus: null };
  let lastState: SimState | null = null;
  let lastScale = 1;
  const saveNote = "Autosaves every 30 s";

  // Top line + need bars.
  // The portrait ring is the only always-on vitals mark: a tap opens
  // the labelled bars. Recentering is a double-tap on the map.
  const needs = el("div", "hud-needs");
  needs.addEventListener("click", () => needs.classList.remove("open"));
  const vitals = createVitals(() => needs.classList.toggle("open"));
  const top = el("div", "hud-top");
  const clock = el("div", "hud-clock");
  const mind = createMindGauge();
  top.append(vitals.element, clock, mind.element);
  const barFills = new Map<string, HTMLElement>();
  const barRows = new Map<string, HTMLElement>();
  for (const bar of needBars({ hunger: 0, thirst: 0, warmth: 0, energy: 0, hp: 0, maxHp: 1 })) {
    const row = el("div", "hud-need");
    row.title = bar.label;
    const label = el("span", "hud-need-label", bar.label);
    const track = el("span", "hud-need-track");
    const fill = el("span", "hud-need-fill");
    track.append(fill);
    row.append(label, track);
    needs.append(row);
    barFills.set(bar.id, fill);
    barRows.set(bar.id, row);
  }

  // Party strip on the left edge, under the need bars (12.15).
  const partyStrip = el("div", "hud-party");
  partyStrip.hidden = true;

  // Messages + current action above the bottom bar.
  const toasts = createToasts();
  const actionRow = el("div", "hud-action");
  const ring = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  ring.setAttribute("class", "hud-ring");
  ring.setAttribute("viewBox", "0 0 32 32");
  const ringBg = document.createElementNS("http://www.w3.org/2000/svg", "circle");
  const ringFg = document.createElementNS("http://www.w3.org/2000/svg", "circle");
  for (const circle of [ringBg, ringFg]) {
    circle.setAttribute("cx", "16");
    circle.setAttribute("cy", "16");
    circle.setAttribute("r", String(RING_R));
  }
  ringBg.setAttribute("class", "hud-ring-bg");
  ringFg.setAttribute("class", "hud-ring-fg");
  ringFg.style.strokeDasharray = String(RING_C);
  ringFg.style.strokeDashoffset = String(RING_C);
  ring.append(ringBg, ringFg);
  const actionLabel = el("span", "hud-action-label");
  const stopButton = el("button", "hud-pill hud-stop", "Stop");
  stopButton.type = "button";
  stopButton.addEventListener("click", () =>
    cb.onCommand({ kind: "stop", actor: heroId() }));
  actionRow.append(ring, actionLabel, stopButton);

  // Sheet + bottom bar.
  const sheetEl = el("section", "hud-sheet");
  sheetEl.hidden = true;
  const sheetHead = el("div", "hud-sheet-head");
  const sheetTitle = el("span", "hud-sheet-title");
  const sheetClose = el("button", "hud-sheet-close", "Close");
  sheetClose.type = "button";
  sheetClose.addEventListener("click", () => openSheet(null));
  sheetHead.append(sheetTitle, sheetClose);
  const sheetBody = el("div", "hud-sheet-body");
  sheetEl.append(sheetHead, sheetBody);
  // Swipe down on the head closes; the body scrolls on its own.
  let swipeY: number | null = null;
  sheetHead.addEventListener("pointerdown", (e) => { swipeY = e.clientY; });
  sheetHead.addEventListener("pointermove", (e) => {
    if (swipeY !== null && e.clientY - swipeY > 56) { swipeY = null; openSheet(null); }
  });
  sheetHead.addEventListener("pointerup", () => { swipeY = null; });
  sheetHead.addEventListener("pointercancel", () => { swipeY = null; });

  const bottom = el("nav", "hud-bottom");
  const tabButtons = new Map<SheetName, HTMLButtonElement>();
  for (const { name, label } of SHEETS) {
    const button = el("button", "hud-tab", label);
    button.type = "button";
    button.addEventListener("click", () => openSheet(sheet === name ? null : name));
    bottom.append(button);
    tabButtons.set(name, button);
  }

  const escapePanel = createEscapePanel(heroId, cb.onCommand);
  const discovery = createDiscoveryPanel(heroId, cb.onCommand);
  const adrift = createAdriftPanel(cb.onCommand);
  const endScreen = createEndScreen(() => cb.onNewGame(null));
  const creation = createCreationSheet(cb.onCreateCharacter);
  const wheel = createWheel((item) => {
    if (item.command) cb.onCommand(item.command);
    else if (item.sheet) openSheet(item.sheet);
  });
  root.append(top, needs, partyStrip, escapePanel.element, discovery.element, adrift.element, toasts.element,
    actionRow, sheetEl, bottom, wheel.element, endScreen.element, creation.element);

  function openSheet(name: SheetName | null): void {
    sheet = name;
    root.dataset.sheet = name ?? "";
    sheetSignature = "";
    sheetEl.hidden = name === null;
    for (const [tab, button] of tabButtons) button.classList.toggle("active", tab === name);
    if (name === "menu") menuNonce += 1;
    if (name !== null) {
      const label = SHEETS.find((s) => s.name === name)?.label ?? name;
      sheetTitle.textContent = name === "bag" || name === "craft" ? `Inspire: ${label}` : label;
      if (lastState) renderSheet(lastState);
    }
  }

  function rowButton(label: string, onClick: () => void, disabled = false): HTMLButtonElement {
    const button = el("button", "hud-row-btn", label);
    button.type = "button";
    button.disabled = disabled;
    button.addEventListener("click", onClick);
    return button;
  }

  function renderSheet(state: SimState): void {
    const hero = state.actors[0];
    if (!hero || !sheet) return;
    const signature = JSON.stringify([
      sheet,
      sheet === "bag" ? [bagModel(hero), bagView.tab] : null,
      sheet === "craft" ? [craftModel(state, hero), craftView.tab] : null,
      sheet === "journal" ? [journalModel(state, feed), statusLines(state)] : null,
      sheet === "menu" ? [state.seed, saveNote, menuNonce, cb.soundMuted?.()] : null,
      sheet === "party" ? [partySheetSignature(state), partyView.focus] : null,
    ]);
    if (signature === sheetSignature) return;
    sheetSignature = signature;
    // A journal rebuild (new narration) must not eat a half-typed
    // say line or its focus.
    const sayInput = sheet === "journal"
      ? sheetBody.querySelector<HTMLInputElement>("input.hud-seed") : null;
    const sayDraft = sayInput?.value ?? "";
    const sayFocused = sayInput !== null && document.activeElement === sayInput;
    sheetBody.replaceChildren();
    if (sheet === "bag") {
      renderBagSheet(sheetBody, bagModel(hero), bagView, heroId(), cb.onCommand, (tab) => {
        bagView.tab = tab;
        sheetSignature = "";
        if (lastState) renderSheet(lastState);
      });
    } else if (sheet === "craft") {
      renderCraftSheet(sheetBody, craftModel(state, hero), craftView, heroId(), cb.onCommand, (tab) => {
        craftView.tab = tab;
        sheetSignature = "";
        if (lastState) renderSheet(lastState);
      });
    } else if (sheet === "party") {
      renderPartySheet(sheetBody, state, heroId, cb.onCommand, rowButton, partyView, (focus) => {
        partyView.focus = focus;
        sheetSignature = "";
        if (lastState) renderSheet(lastState);
      });
    } else if (sheet === "journal") {
      renderJournal(sheetBody, state, feed, cb.onSay, rowButton);
      if (sayDraft || sayFocused) {
        const input = sheetBody.querySelector<HTMLInputElement>("input.hud-seed");
        if (input) {
          input.value = sayDraft;
          if (sayFocused) input.focus();
        }
      }
    } else if (sheet === "menu") {
      sheetBody.append(el("p", "hud-empty", `Island seed ${state.seed} · ${saveNote}`));
      const seedRow = el("div", "hud-row");
      const seedInput = el("input", "hud-seed");
      seedInput.type = "number";
      seedInput.placeholder = "Seed (blank = random)";
      seedInput.setAttribute("aria-label", "New game seed");
      seedRow.append(seedInput, rowButton("New game", () => {
        const parsed = Number(seedInput.value);
        cb.onNewGame(seedInput.value.trim() && Number.isFinite(parsed) ? Math.floor(parsed) : null);
      }));
      sheetBody.append(seedRow);
      if (cb.onMute) {
        const muted = cb.soundMuted?.() === true;
        const soundRow = el("div", "hud-row");
        soundRow.append(el("span", "hud-row-main", muted ? "Sound is off" : "Sound is on"),
          rowButton(muted ? "Unmute" : "Mute", () => cb.onMute?.(!muted)));
        sheetBody.append(soundRow);
      }
      if (cb.backupAvailable?.()) {
        const backupRow = el("div", "hud-row");
        backupRow.append(el("span", "hud-row-main", "Previous run kept as a backup"),
          rowButton("Restore", () => cb.onRestore?.()));
        sheetBody.append(backupRow);
      }
      sheetBody.append(el("p", "hud-empty",
        "Tap ground to walk, tap a thing to use it, long-press for more. Menus never pause the world."));
      sheetBody.append(el("p", "hud-empty",
        "Saves from the old turn-based game don't carry over."));
      renderAiSettings(sheetBody, cb.directorConfig(), (config) => {
        cb.onDirectorConfig(config);
        menuNonce += 1; // rebuild with the saved status line
        sheetSignature = "";
        if (lastState) renderSheet(lastState);
      }, rowButton);
    }
  }

  let clockText = "";
  let partyText = "";
  let actionText = "";
  // Rendered-value caches: update() writes DOM only on change, so a
  // steady HUD costs no style/layout work between frames (perf gate).
  const barCache = new Map<string, string>();
  let ringCache = -1;
  function update(state: SimState, timeScale: number): void {
    lastState = state;
    lastScale = timeScale;
    const hero = state.actors[0];
    const drifting = state.parasite.adrift !== null;
    root.classList.toggle("adrift", drifting);
    if (drifting && (sheet || wheel.isOpen)) { openSheet(null); wheel.close(); }
    const model = clockModel(state.step, timeScale, state.seed);
    const text = `Day ${model.day} · ${model.time} · ${model.weather}` +
      (model.speedMark ? ` · ${model.speedMark}` : "");
    if (text !== clockText) {
      clockText = text;
      clock.textContent = text;
      clock.classList.toggle("fast", model.speedMark !== null);
    }
    if (hero) {
      const bars = needBars(hero.needs);
      vitals.set(bars);
      mind.set(hero.mind.strain, hero.mind.suspicion);
      for (const bar of bars) {
        const rendered = `${Math.round(bar.value)}|${bar.state}`;
        if (barCache.get(bar.id) === rendered) continue;
        barCache.set(bar.id, rendered);
        const fill = barFills.get(bar.id);
        const row = barRows.get(bar.id);
        if (fill) fill.style.width = `${Math.round(bar.value)}%`;
        if (row) row.dataset.state = bar.state;
      }
      const action = actionModel(hero);
      const label = action?.label ?? "";
      const actionKey = `${label}|${action?.canStop}|${action?.sleeping}|${hero.asleep}|${hero.dead}`;
      if (actionKey !== actionText) {
        actionText = actionKey;
        actionLabel.textContent = label;
        actionRow.classList.toggle("idle", action === null);
        ring.style.visibility = action?.progress != null ? "visible" : "hidden";
        stopButton.hidden = !(action?.canStop);
        stopButton.textContent = action?.sleeping ? "Wake" : "Stop";
      }
      if (action?.progress != null && Math.abs(action.progress - ringCache) > 0.005) {
        ringCache = action.progress;
        ring.style.visibility = "visible";
        ringFg.style.strokeDashoffset = String(RING_C * (1 - action.progress));
      }
    }
    const partySig = partyStripSignature(state);
    if (partySig !== partyText) {
      partyText = partySig;
      renderPartyStrip(partyStrip, state, () => openSheet("party"));
    }
    toasts.show(visibleMessages(feed));
    escapePanel.update(state);
    discovery.update(state);
    adrift.update(state);
    endScreen.update(state);
    if (sheet) renderSheet(state);
  }

  return {
    update,
    pushEvents(events) {
      for (const event of events) {
        const line = tagFeed(event, eventMessage(event, lastState ?? undefined), lastState ?? undefined);
        if (line) feed = pushMessage(feed, line);
      }
      if (lastState) update(lastState, lastScale);
    },
    notice(text) {
      feed = pushMessage(feed, text);
      if (lastState) update(lastState, lastScale);
    },
    openSheet,
    openWheel(wheelModel, point) { wheel.open(wheelModel, point); },
    closeWheel() { wheel.close(); },
    showCreation() { creation.show(); },
    get sheet() { return sheet; },
    get menuOpen() { return sheet !== null || wheel.isOpen; },
  };
}
