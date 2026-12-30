// Phone HUD (plan.md 12.15, S2-T6): the world fills the screen and
// this sits on top of it. Bag/Craft/Party/Journal/Menu in thumb
// reach, short messages, goal corner, escape/discovery/adrift
// panels. The direct remnants (clock/vitals/needs/mind/party
// strip/action row) live in hud-direct.ts and are built only for
// ?scenario= states; colony chrome replaces them. Sheets slide
// up over at most 55% of the height and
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
  craftModel, eventMessage, journalModel, pushMessage, visibleMessages,
} from "./model.ts";
import { renderJournal, statusLines } from "./hud-director.ts";
import { renderMenuSheet } from "./hud-menu.ts";
import { createTabs } from "./hud-tabs.ts";
import { createCues } from "./hud-cues.ts";
import { createGoalPill } from "./hud-goal.ts";
import { tagFeed } from "./feed-tag.ts";
import { createToasts } from "./hud-toast.ts";
import {
  partyAlert, partySheetSignature, renderPartySheet,
} from "./hud-party.ts";
import { createDirectHud } from "./hud-direct.ts";
import type { PartyView } from "./hud-party.ts";
import { createCreationSheet } from "./hud-character.ts";
import { createEscapePanel } from "./hud-escape.ts";
import { createDiscoveryPanel } from "./hud-discovery.ts";
import { createAdriftPanel } from "./hud-adrift.ts";
import { renderCraftSheet } from "./hud-craft.ts";
import { renderBagSheet } from "./hud-bag.ts";
import { bagLoreModel } from "./bag-lore.ts";
import type { BagGroup } from "./model.ts";
import type { CraftGroup } from "./craft-model.ts";
import "./hud.css";
import "./hud-rail.css";
import "./hud-bag.css";
import "./hud-voice.css";
import "./hud-party.css";
import "./hud-craft.css";
import "./hud-cues.css";
import "./hud-era.css";
import "./hud-corner.css";

export type SheetName = "bag" | "craft" | "party" | "journal" | "menu";

export interface HudCallbacks {
  onCommand(command: Command): void;
  onNewGame(seed: number | null): void;
  // The run New game replaced (#267): Menu offers a swap back while one is stored.
  backupAvailable?(): boolean;
  onRestore?(): void;
  // Sound mute toggle in the Menu (#270).
  prefRows?(): { text: string; flip(): void }[];
  soundMuted?(): boolean;
  onMute?(muted: boolean): void;
  // Story director settings + free-form say (S5-T3).
  directorConfig(): DirectorConfig;
  onDirectorConfig(config: DirectorConfig): void;
  onSay(text: string): void;
  // A new game starts from a name alone.
  onCreateCharacter(household: string, name: string, voice: string): void;
  // Panels replace, never stack: a sheet opening closes colony panels.
  onSheet?(name: SheetName | null): void;
  // Colony is the game: the direct remnants (clock, vitals, needs,
  // mind gauge, party strip, action row) are not rendered or
  // updated at all. They stay for ?scenario= states, where no
  // colony chrome replaces them (adrift included).
  colony?: boolean;
  // Escape/discovery opening closes colony panels; while a colony
  // panel is open they yield instead of stacking (and return when
  // it closes, their condition permitting).
  onTransientOpen?(): void;
  otherPanelOpen?(): boolean;
}

export interface Hud {
  update(state: SimState, timeScale: number): void;
  pushEvents(events: SimEvent[]): void;
  notice(text: string): void;
  openSheet(name: SheetName | null): void;
  // Re-apply escape/discovery suppression at once (a colony panel
  // just opened/closed), instead of waiting for the next update.
  refreshPanels(): void;
  showCreation(): void;
  readonly sheet: SheetName | null;
  // True while a sheet is open: hero autonomy waits.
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

  const colony = cb.colony === true;
  const toasts = createToasts();
  // Direct remnants: not built (hence not rendered/updated) in
  // colony; scenario states keep them (see hud-direct.ts).
  const direct = colony ? null : createDirectHud(heroId, cb.onCommand,
    () => openSheet("party"),
    (line) => { feed = pushMessage(feed, line); });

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

  const tabs = createTabs(SHEETS, (name) =>
    openSheet(sheet === name ? null : (name as SheetName)));

  const goalPill = createGoalPill();
  const cues = createCues({
    tab: (tone, name = "voice") => tabs.pulse(name, tone),
    eye: () => direct?.pulseMind(),
    say: (line) => { feed = pushMessage(feed, line); },
  });
  const escapePanel = createEscapePanel(heroId, cb.onCommand);
  const discovery = createDiscoveryPanel(heroId, cb.onCommand);
  const adrift = createAdriftPanel(cb.onCommand);
  const creation = createCreationSheet(cb.onCreateCharacter);
  root.append(...(direct?.elements ?? []),
    goalPill.element, escapePanel.element, discovery.element,
    adrift.element, toasts.element, sheetEl, tabs.element,
    creation.element);

  let sheetScrollReset = true;
  function openSheet(name: SheetName | null): void {
    if (name !== sheet) sheetScrollReset = true;
    sheet = name;
    root.dataset.sheet = name ?? "";
    sheetSignature = "";
    sheetEl.hidden = name === null;
    cb.onSheet?.(name);
    tabs.setActive(name);
    refreshPanels();
    if (name === "menu") menuNonce += 1;
    if (name !== null) {
      const label = SHEETS.find((s) => s.name === name)?.label ?? name;
      sheetTitle.textContent = label;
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
      sheet === "bag" ? [bagLoreModel(state, hero), bagView.tab] : null,
      sheet === "craft" ? [craftModel(state, hero), craftView.tab] : null,
      sheet === "journal" ? [journalModel(state, feed), statusLines(state)] : null,
      sheet === "menu" ? [state.seed, saveNote, menuNonce, cb.soundMuted?.(), cb.prefRows?.().map((p) => p.text), state.parasite.difficulty] : null,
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
    // Live repaint preserves scroll (same sheet); a sheet switch
    // starts at the top. No pause: the world keeps running.
    const scrollTop = sheetScrollReset ? 0 : sheetBody.scrollTop;
    sheetScrollReset = false;
    sheetBody.replaceChildren();
    if (sheet === "bag") {
      renderBagSheet(sheetBody, bagLoreModel(state, hero), bagView, heroId(), cb.onCommand, (tab) => {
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
      renderMenuSheet(sheetBody, state, cb, rowButton, () => {
        menuNonce += 1;
        sheetSignature = "";
        if (lastState) renderSheet(lastState);
      });
    }
    sheetBody.scrollTop = Math.min(scrollTop,
      Math.max(0, sheetBody.scrollHeight - sheetBody.clientHeight));
  }

  let transientWas = false;
  function refreshPanels(): void {
    if (!lastState) return;
    const suppressed = sheet !== null || (cb.otherPanelOpen?.() ?? false);
    const disc = discovery.update(lastState, suppressed);
    escapePanel.update(lastState, suppressed || disc);
  }
  function update(state: SimState, timeScale: number): void {
    lastState = state;
    lastScale = timeScale;
    direct?.update(state, timeScale);
    toasts.show(visibleMessages(feed));
    // Escape/discovery in the sheet slot (<=55dvh): discovery (the
    // urgent prompt) beats the barge panel; either opening closes
    // sheet + colony panels, and either yields while one of those
    // is open afterwards, returning when it closes.
    const suppressed = sheet !== null || (cb.otherPanelOpen?.() ?? false);
    const disc = discovery.update(state, suppressed);
    const esc = escapePanel.update(state, suppressed || disc);
    const transient = disc || esc;
    if (transient && !transientWas && suppressed) {
      if (sheet) openSheet(null);
      cb.onTransientOpen?.();
      discovery.update(state, false);
      escapePanel.update(state, disc);
    }
    transientWas = transient;
    adrift.update(state);
    tabs.setBadge("party", partyAlert(state));
    cues.update(state, feed.at(-1)), goalPill.update(state);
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
    refreshPanels,
    showCreation() { creation.show(); },
    get sheet() { return sheet; },
    get menuOpen() { return sheet !== null; },
  };
}
