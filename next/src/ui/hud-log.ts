// The Log pane in the Voice sheet: the thoughts the voice sent and what he
// made of each (ui/log-model.ts). Read-only; sends no command. DOM only.
import type { SimState } from "../sim/state.ts";
import { eraCardModel } from "./era-card-model.ts";
import { eraCardBody } from "./hud-era-card.ts";
import { logModel } from "./log-model.ts";

function el(tag: "div" | "p" | "span", className: string, text?: string): HTMLElement {
  const node = document.createElement(tag);
  node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

export function renderLog(body: HTMLElement, state: SimState): void {
  const model = logModel(state);
  const era = eraCardModel(state);
  if (era) body.append(eraCardBody(era));
  if (model.rows.length === 0) {
    body.append(el("p", "hud-empty", model.empty));
    return;
  }
  body.append(el("p", "hud-row-sub", model.summary));
  for (const row of model.rows) {
    const item = el("div", `hud-log-row hud-log-${row.tone}`);
    const head = el("div", "hud-log-head");
    head.append(el("span", "hud-log-label", row.label), el("span", "hud-log-outcome", row.outcome));
    item.append(head, el("p", "hud-log-text", row.text), el("span", "hud-log-day", row.day));
    body.append(item);
  }
}
