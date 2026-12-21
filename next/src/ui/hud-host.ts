// The Host panel in the Voice sheet: who the voice is riding and where he
// stands toward it (ui/host-model.ts). Read-only; sends no command. DOM only.
import type { SimState } from "../sim/state.ts";
import { hostModel } from "./host-model.ts";

function el(tag: "div" | "p" | "span", className: string, text?: string): HTMLElement {
  const node = document.createElement(tag);
  node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function row(label: string, value: string): HTMLElement {
  const line = el("div", "hud-host-row");
  line.append(el("span", "hud-host-label", label), el("span", "hud-host-value", value));
  return line;
}

export function renderHost(body: HTMLElement, state: SimState): void {
  const model = hostModel(state);
  if (!model.hasHost) {
    body.append(el("p", "hud-empty", "The voice has no host right now."));
    return;
  }
  const card = el("div", "hud-voice-tone");
  card.append(el("div", "hud-voice-tone-title", model.name));
  card.append(row("Year", model.year), row("Doing", model.doing), row("Mood", model.mood));
  if (model.lacking.length > 0) card.append(row("Lacking", model.lacking.join(", ")));
  if (model.effects.length > 0) card.append(row("Feeling", model.effects.join(", ")));
  body.append(card);
  const mind = el("div", "hud-voice-tone");
  mind.append(el("div", "hud-voice-tone-title", "His mind"));
  mind.append(row("Open to thoughts", model.open.label), el("p", "hud-row-sub", model.open.hint));
  mind.append(el("p", "hud-voice-info", model.voice));
  if (model.path) mind.append(el("p", "hud-voice-info", model.path));
  if (model.pending) mind.append(el("p", "hud-row-sub", model.pending));
  body.append(mind);
}
