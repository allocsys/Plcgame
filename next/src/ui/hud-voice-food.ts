// "What he has learned about food" lines in the Voice sheet's first group
// (below his dream and fear): which food sources have worked for him and
// which let him down. Read-only: nothing here sends a command.
import type { SimState } from "../sim/state.ts";
import { foodMemoryModel } from "./food-memory-model.ts";

function line(className: string, text: string): HTMLElement {
  const node = document.createElement("p");
  node.className = className;
  node.textContent = text;
  return node;
}

export function renderFood(body: HTMLElement, state: SimState): void {
  const model = foodMemoryModel(state);
  if (!model.hasHost || model.rows.length === 0) return;
  body.append(line("hud-row-sub", "What he has learned about food"));
  for (const row of model.rows) body.append(line("hud-empty", row.text));
}
