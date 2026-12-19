// Debt section of the Voice sheet: his ask (an answer is a favor that
// builds debt) and the collect button (a guaranteed thought, paid for in
// debt, suspicion and his mood). The sim re-validates every command.
import type { Command } from "../sim/commands.ts";
import type { SimState } from "../sim/state.ts";
import { debtModel } from "./debt-model.ts";

type RowButton = (label: string, onClick: () => void, disabled?: boolean) => HTMLButtonElement;

function el(className: string, text: string, tag: "div" | "p" | "span" = "p"): HTMLElement {
  const node = document.createElement(tag);
  node.className = className;
  node.textContent = text;
  return node;
}

export function renderDebt(
  body: HTMLElement,
  state: SimState,
  onCommand: (command: Command) => void,
  rowButton: RowButton,
): void {
  const model = debtModel(state);
  if (!model.visible) return;
  body.append(el("hud-empty",
    `Debt: he owes the voice ${model.debt} of 100. Answering when he asks builds ${model.favor}; ` +
    `collecting spends ${model.cost}, rattles him and sours his mood.`));
  if (model.asking) {
    body.append(el("hud-row-sub",
      "He is asking the voice what to do. An answer now costs him no strain, and it is a favor."));
  }
  if (model.nearHostile) {
    body.append(el("hud-row-sub", "He is close to refusing the voice for good. One more collection turns him hostile."));
  }
  if (model.reason) body.append(el("hud-row-sub", `Cannot collect: ${model.reason}.`));
  if (model.options.length === 0) {
    body.append(el("hud-row-sub", "Nothing near him to point him at."));
    return;
  }
  for (const option of model.options) {
    const row = el("hud-row", "", "div");
    row.append(el("hud-row-main", option.label, "span"));
    if (model.asking) row.append(rowButton("Answer", () => onCommand(option.answer)));
    row.append(rowButton("Collect", () => onCommand(option.collect), model.reason !== null));
    body.append(row);
  }
}
