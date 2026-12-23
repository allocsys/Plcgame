// The Voice sheet: a Host pane, a Powers pane and the Log. Powers has a
// header (level, progress, hosts), a "do this now" card and a grid of
// tiles (voice-groups.ts), each opening sections from their own files.
// DOM only; the models are in voice-model.ts and voice-groups.ts.
import type { Command } from "../sim/commands.ts";
import type { SimState } from "../sim/state.ts";
import { renderAnswers } from "./hud-voice-answers.ts";
import { renderDebt } from "./hud-voice-debt.ts";
import { renderDog } from "./hud-voice-dog.ts";
import { renderDreams } from "./hud-voice-dream.ts";
import { renderEchoes } from "./hud-voice-echoes.ts";
import { echoModel } from "./echo-model.ts";
import { renderFood } from "./hud-voice-food.ts";
import { foodMemoryModel } from "./food-memory-model.ts";
import { renderHost } from "./hud-host.ts";
import { renderLog } from "./hud-log.ts";
import { renderOvershadow } from "./hud-voice-overshadow.ts";
import { renderPaths } from "./hud-voice-paths.ts";
import { renderSigns } from "./hud-voice-signs.ts";
import { renderWants } from "./hud-voice-wants.ts";
import { voiceModel } from "./voice-model.ts";
import type { ToneModel } from "./voice-model.ts";
import { defaultOpenGroup, levelLabel, voiceGroups } from "./voice-groups.ts";
import type { VoiceGroup, VoiceGroupId } from "./voice-groups.ts";
import { wantsModel } from "./wants-model.ts";

type RowButton = (label: string, onClick: () => void, disabled?: boolean) => HTMLButtonElement;
type Sections = (body: HTMLElement) => void;

// Which tile is open; null = the grid. Kept here so a rebuild of the
// sheet keeps the player's choice.
type Tile = VoiceGroupId | "tone";
let openTile: Tile | null = null;

function el(tag: "div" | "p" | "span", className: string, text?: string): HTMLElement {
  const node = document.createElement(tag);
  node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

// Which pane the sheet shows: the host (who he is, how he stands toward
// the voice), the voice's powers, or the log of thoughts sent. Kept here
// so a rebuild keeps the choice.
type Pane = "host" | "voice" | "log";
let pane: Pane = "voice";

function renderPanes(body: HTMLElement, host: HTMLElement, voice: HTMLElement, log: HTMLElement): void {
  const seg = el("div", "hud-seg hud-pane-seg");
  const buttons = new Map<Pane, HTMLButtonElement>();
  const sync = (): void => {
    for (const [id, button] of buttons) button.classList.toggle("active", pane === id);
    host.hidden = pane !== "host";
    voice.hidden = pane !== "voice";
    log.hidden = pane !== "log";
  };
  for (const [id, label] of [["host", "Host"], ["voice", "Powers"], ["log", "Log"]] as const) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "hud-seg-btn";
    button.textContent = label;
    button.addEventListener("click", () => {
      pane = id;
      sync();
    });
    buttons.set(id, button);
    seg.append(button);
  }
  body.append(seg, host, voice, log);
  sync();
}

function renderHeader(body: HTMLElement, state: SimState): void {
  const model = voiceModel(state);
  const label = levelLabel(model);
  const top = el("div", "hud-voice-top");
  top.append(el("span", "hud-voice-level", label.level), el("span", "hud-voice-hosts", label.hosts));
  const track = el("div", "hud-voice-track");
  const fill = el("span", "hud-voice-fill");
  fill.style.width = `${Math.round(model.xpShare * 100)}%`;
  track.append(fill);
  body.append(top, track, el("p", "hud-voice-next", label.next));
}

function renderTone(body: HTMLElement, tone: ToneModel, onCommand: (c: Command) => void): void {
  const card = el("div", "hud-voice-tone");
  card.append(el("div", "hud-voice-tone-title", "Tone"));
  const seg = el("div", "hud-seg");
  for (const option of tone.options) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "hud-seg-btn";
    button.textContent = option.label;
    button.classList.toggle("active", option.active);
    button.disabled = !option.active && !tone.canChange;
    button.addEventListener("click", () => {
      if (!option.active) onCommand({ kind: "tone", tone: option.tone });
    });
    seg.append(button);
  }
  card.append(seg);
  if (tone.firstChoice) {
    card.append(el("p", "hud-row-sub", "How does the voice speak? The first choice is free."));
    for (const option of tone.options) card.append(el("p", "hud-voice-info", `${option.label}: ${option.info}`));
  } else {
    const active = tone.options.find((o) => o.active);
    if (active) card.append(el("p", "hud-voice-info", active.info));
    if (tone.warn) card.append(el("p", "hud-row-sub", tone.warn));
    if (!tone.canChange && tone.nextChangeLevel !== null) {
      card.append(el("p", "hud-row-sub", `It can change again at level ${tone.nextChangeLevel}.`));
    } else if (!tone.canChange) {
      card.append(el("p", "hud-row-sub", "The tone is set for good."));
    }
  }
  body.append(card);
}

// The tiles, or the one section opened from them. "tone" is a tile too.
function renderTiles(body: HTMLElement, groups: VoiceGroup[], tone: ToneModel, sections: Record<Tile, Sections>): void {
  if (openTile !== null && openTile !== "tone" && !groups.some((g) => g.id === openTile)) openTile = null;
  const root = el("div", "hud-tiles-root");
  body.append(root);
  const show = (tile: Tile | null): void => {
    openTile = tile;
    draw();
  };
  const action = (className: string, text: string, tile: Tile | null): HTMLButtonElement => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = className;
    button.textContent = text;
    button.addEventListener("click", () => show(tile));
    return button;
  };
  const draw = (): void => {
    root.replaceChildren();
    if (openTile !== null) {
      const content = el("div", "hud-tile-body");
      sections[openTile](content);
      root.append(action("hud-tile-back", "\u2039 All powers", null), content);
      return;
    }
    const due = tone.firstChoice ? "tone" : defaultOpenGroup(groups);
    const now = el("div", "hud-donow");
    now.append(el("div", "hud-donow-kicker", "Do this now"));
    if (due === null) {
      now.append(el("div", "hud-donow-text", "Nothing waits on you. Watch him."));
    } else {
      const group = groups.find((g) => g.id === due);
      const text = group ? `${group.title}: ${group.summary}` : "Choose how the voice speaks. The first choice is free.";
      now.append(el("div", "hud-donow-text", text), action("hud-donow-btn", "Open", due));
    }
    const grid = el("div", "hud-tiles");
    const tiles: { id: Tile; title: string; summary: string; attention: boolean }[] = [
      ...groups,
      { id: "tone", title: "Tone", summary: tone.options.find((o) => o.active)?.label ?? "Not chosen", attention: tone.firstChoice },
    ];
    for (const tile of tiles) {
      const button = action("hud-tile", "", tile.id);
      button.classList.toggle("attention", tile.attention);
      button.append(el("span", "hud-tile-title", tile.title), el("span", "hud-row-sub", tile.summary));
      grid.append(button);
    }
    root.append(now, grid);
  };
  draw();
}

export function renderVoiceSheet(
  body: HTMLElement,
  state: SimState,
  onCommand: (command: Command) => void,
  rowButton: RowButton,
  onMore: () => void,
): void {
  const model = voiceModel(state);
  const hostPane = el("div", "hud-pane");
  const voicePane = el("div", "hud-pane");
  const logPane = el("div", "hud-pane");
  renderHost(hostPane, state, onCommand, onMore);
  renderLog(logPane, state);
  renderPanes(body, hostPane, voicePane, logPane);
  renderHeader(voicePane, state);
  const sections: Record<Tile, Sections> = {
    tone: (b) => renderTone(b, model.tone, onCommand),
    wants: (b) => {
      renderWants(b, state);
      renderFood(b, state);
    },
    echoes: (b) => renderEchoes(b, state),
    stir: (b) => {
      renderSigns(b, state, onCommand, rowButton);
      renderDreams(b, state, onCommand, rowButton);
      renderOvershadow(b, state, onCommand, rowButton);
    },
    owed: (b) => {
      renderDebt(b, state, onCommand, rowButton);
      renderDog(b, state, onCommand, rowButton);
    },
    paths: (b) => {
      renderPaths(b, state, onCommand, rowButton);
      renderAnswers(b, state, onCommand, rowButton);
    },
  };
  const groups = voiceGroups(model, wantsModel(state), foodMemoryModel(state), echoModel(state));
  renderTiles(voicePane, groups, model.tone, sections);
}
