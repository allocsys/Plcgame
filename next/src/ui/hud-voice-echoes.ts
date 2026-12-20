// "What it remembers" in the Voice sheet: the echo of each skill the voice
// has banked from its hosts, and what they learned about food. Read-only:
// nothing here sends a command.
import type { SimState } from "../sim/state.ts";
import { echoModel } from "./echo-model.ts";

function line(className: string, text: string): HTMLElement {
  const node = document.createElement("p");
  node.className = className;
  node.textContent = text;
  return node;
}

export function renderEchoes(body: HTMLElement, state: SimState): void {
  const model = echoModel(state);
  if (!model.hasEchoes) return;
  if (model.rows.length > 0) {
    body.append(line("hud-row-sub", "Thoughts about these land easier and cost less strain for the next host."));
    for (const row of model.rows) body.append(line("hud-empty", row.text));
  }
  if (model.food.length > 0) {
    body.append(line("hud-row-sub", "What its hosts learned about food"));
    for (const row of model.food) body.append(line("hud-empty", row.text));
  }
}
