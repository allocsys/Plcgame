// Dreams section of the Voice sheet: while the host sleeps, whisper him a
// thought at half the price; it waits for morning. The sim re-validates.
import type { Command } from "../sim/commands.ts";
import type { SimState } from "../sim/state.ts";
import { dreamModel } from "./dream-model.ts";

type RowButton = (label: string, onClick: () => void, disabled?: boolean) => HTMLButtonElement;

function el(className: string, text: string, tag: "div" | "p" | "span" = "p"): HTMLElement {
  const node = document.createElement(tag);
  node.className = className;
  node.textContent = text;
  return node;
}

export function renderDreams(
  body: HTMLElement,
  state: SimState,
  onCommand: (command: Command) => void,
  rowButton: RowButton,
): void {
  const model = dreamModel(state);
  if (!model.hasHost) return;
  body.append(el("hud-empty", model.asleep
    ? "He is asleep: the voice can whisper him a dream. Half the strain and suspicion, and he acts on it when he wakes."
    : "Dreams: only while he sleeps. A whispered thought then costs half the strain and suspicion."));
  if (model.waiting) body.append(el("hud-row-sub", "A dream waits in him for morning."));
  if (!model.asleep) return;
  if (model.reason) body.append(el("hud-row-sub", `Not now: ${model.reason}.`));
  else if (model.odd) body.append(el("hud-row-sub", "Another dream so soon would look odd to him."));
  if (model.options.length === 0) {
    body.append(el("hud-row-sub", "Nothing near him to dream of."));
    return;
  }
  for (const option of model.options) {
    const row = el("hud-row", "", "div");
    row.append(el("hud-row-main", `He dreams of: ${option.label}`, "span"));
    row.append(rowButton("Dream", () => onCommand(option.command), model.reason !== null));
    body.append(row);
  }
}
