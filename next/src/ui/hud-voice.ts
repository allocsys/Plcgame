// The Voice sheet: what the parasite is, and what the player can set on
// it. A header (level, progress, hosts), the tone switch, then four
// collapsible groups (voice-groups.ts) holding the sections, each from
// its own file. One group is open at a time. DOM only; the models are in
// voice-model.ts and voice-groups.ts.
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

// Which group is open. undefined = not chosen yet (the first group that
// wants an answer opens); null = the player closed them all. Kept here so
// a rebuild of the sheet keeps the player's choice.
let openGroup: VoiceGroupId | null | undefined;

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

function renderGroups(body: HTMLElement, groups: VoiceGroup[], sections: Record<VoiceGroupId, Sections>): void {
  if (openGroup === undefined || (openGroup !== null && !groups.some((g) => g.id === openGroup))) {
    openGroup = defaultOpenGroup(groups);
  }
  const parts = new Map<VoiceGroupId, { head: HTMLButtonElement; content: HTMLElement }>();
  const sync = (): void => {
    for (const [id, part] of parts) {
      const open = openGroup === id;
      part.head.setAttribute("aria-expanded", String(open));
      part.content.hidden = !open;
    }
  };
  for (const group of groups) {
    const wrap = el("div", "hud-vgroup");
    const head = document.createElement("button");
    head.type = "button";
    head.className = "hud-vgroup-head";
    const text = el("span", "hud-vgroup-text");
    text.append(el("span", "hud-vgroup-title", group.title), el("span", "hud-row-sub", group.summary));
    head.append(text);
    if (group.attention) head.append(el("span", "hud-vgroup-dot"));
    head.append(el("span", "hud-vgroup-chev"));
    const content = el("div", "hud-vgroup-body");
    sections[group.id](content);
    head.addEventListener("click", () => {
      openGroup = openGroup === group.id ? null : group.id;
      sync();
    });
    parts.set(group.id, { head, content });
    wrap.append(head, content);
    body.append(wrap);
  }
  sync();
}

export function renderVoiceSheet(
  body: HTMLElement,
  state: SimState,
  onCommand: (command: Command) => void,
  rowButton: RowButton,
): void {
  const model = voiceModel(state);
  renderHeader(body, state);
  const hostPane = el("div", "hud-pane");
  const voicePane = el("div", "hud-pane");
  const logPane = el("div", "hud-pane");
  renderHost(hostPane, state);
  renderLog(logPane, state);
  renderPanes(body, hostPane, voicePane, logPane);
  renderTone(voicePane, model.tone, onCommand);
  const sections: Record<VoiceGroupId, Sections> = {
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
  renderGroups(voicePane, voiceGroups(model, wantsModel(state), foodMemoryModel(state), echoModel(state)), sections);
}
