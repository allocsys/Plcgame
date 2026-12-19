// The Voice sheet: what the parasite is, and what the player can set on
// it. Sections for each part of the voice (tone, signs, paths, debt and
// so on) are added here, each from its own file. DOM only; the model is
// in voice-model.ts.
import type { Command } from "../sim/commands.ts";
import type { SimState } from "../sim/state.ts";
import { renderAnswers } from "./hud-voice-answers.ts";
import { renderDebt } from "./hud-voice-debt.ts";
import { renderDog } from "./hud-voice-dog.ts";
import { renderDreams } from "./hud-voice-dream.ts";
import { renderOvershadow } from "./hud-voice-overshadow.ts";
import { renderPaths } from "./hud-voice-paths.ts";
import { renderSigns } from "./hud-voice-signs.ts";
import { renderWants } from "./hud-voice-wants.ts";
import { voiceModel } from "./voice-model.ts";
import type { ToneModel } from "./voice-model.ts";

type RowButton = (label: string, onClick: () => void, disabled?: boolean) => HTMLButtonElement;

function el(tag: "div" | "p" | "span", className: string, text?: string): HTMLElement {
  const node = document.createElement(tag);
  node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function renderTone(body: HTMLElement, tone: ToneModel, onCommand: (c: Command) => void, rowButton: RowButton): void {
  body.append(el("p", "hud-empty", tone.firstChoice
    ? "How does the voice speak? Choose a tone (the first choice is free)."
    : `Tone: ${tone.options.find((o) => o.active)?.label ?? ""}`));
  for (const option of tone.options) {
    const row = el("div", "hud-row");
    row.append(el("span", "hud-row-main", `${option.label} \u2014 ${option.info}`));
    row.append(rowButton(option.active ? "Chosen" : "Choose",
      () => onCommand({ kind: "tone", tone: option.tone }), option.active || !tone.canChange));
    body.append(row);
  }
  if (tone.warn) body.append(el("p", "hud-row-sub", tone.warn));
  if (!tone.canChange && tone.nextChangeLevel !== null) {
    body.append(el("p", "hud-row-sub", `It can change again at level ${tone.nextChangeLevel}.`));
  } else if (!tone.canChange) {
    body.append(el("p", "hud-row-sub", "The tone is set for good."));
  }
}

export function renderVoiceSheet(
  body: HTMLElement,
  state: SimState,
  onCommand: (command: Command) => void,
  rowButton: RowButton,
): void {
  const model = voiceModel(state);
  body.append(el("p", "hud-empty",
    `The voice \u2014 level ${model.level}${model.atCap ? " (the height of it)" : ""} \u00b7 ` +
    `${model.hosts} host${model.hosts === 1 ? "" : "s"} carried` +
    `${model.adrift ? " \u00b7 adrift" : ""}`));
  const track = el("div", "hud-voice-track");
  const fill = el("span", "hud-voice-fill");
  fill.style.width = `${Math.round(model.xpShare * 100)}%`;
  track.append(fill);
  track.title = model.atCap ? "no higher to climb" : "progress to the next level";
  body.append(track);
  renderTone(body, model.tone, onCommand, rowButton);
  renderWants(body, state);
  renderSigns(body, state, onCommand, rowButton);
  renderDreams(body, state, onCommand, rowButton);
  renderOvershadow(body, state, onCommand, rowButton);
  renderDebt(body, state, onCommand, rowButton);
  renderDog(body, state, onCommand, rowButton);
  renderPaths(body, state, onCommand, rowButton);
  renderAnswers(body, state, onCommand, rowButton);
}
