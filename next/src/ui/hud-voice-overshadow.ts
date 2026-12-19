// Overshadow section of the Voice sheet: an emergency takeover of a
// carrier for a few seconds. The first order pays focus and suspicion;
// follow-ups while the hold lasts are free. The sim re-validates.
import type { Command } from "../sim/commands.ts";
import type { SimState } from "../sim/state.ts";
import { overshadowModel } from "./overshadow-model.ts";

type RowButton = (label: string, onClick: () => void, disabled?: boolean) => HTMLButtonElement;

function el(className: string, text: string, tag: "div" | "p" | "span" = "p"): HTMLElement {
  const node = document.createElement(tag);
  node.className = className;
  node.textContent = text;
  return node;
}

export function renderOvershadow(
  body: HTMLElement,
  state: SimState,
  onCommand: (command: Command) => void,
  rowButton: RowButton,
): void {
  const model = overshadowModel(state);
  if (!model.visible) return;
  body.append(el("hud-empty",
    `Overshadow: take a carrier for a few seconds and give him a plain order. It costs ${model.cost} focus ` +
    "and rattles him, and he pays strain afterwards. Orders while it holds are free."));
  if (model.targets.length === 0) {
    body.append(el("hud-row-sub", model.blocked ?? "No carrier to take yet."));
    return;
  }
  for (const target of model.targets) {
    const row = el("hud-row", "", "div");
    row.append(el("hud-row-main", target.taken ? `${target.name} \u2014 held` : target.name, "span"));
    for (const order of target.orders) {
      row.append(rowButton(order.label, () => onCommand(order.command), target.reason !== null));
    }
    body.append(row);
    if (target.reason) body.append(el("hud-row-sub", `${target.name}: ${target.reason}.`));
  }
}
