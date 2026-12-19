// Signs section of the Voice sheet: stir a real thing near the host so
// he finds it himself. Costs focus, no strain; the sim re-validates.
import type { Command } from "../sim/commands.ts";
import type { SimState } from "../sim/state.ts";
import { distanceText, signModel } from "./sign-model.ts";

type RowButton = (label: string, onClick: () => void, disabled?: boolean) => HTMLButtonElement;

function el(className: string, text: string, tag: "div" | "p" | "span" = "p"): HTMLElement {
  const node = document.createElement(tag);
  node.className = className;
  node.textContent = text;
  return node;
}

export function renderSigns(
  body: HTMLElement,
  state: SimState,
  onCommand: (command: Command) => void,
  rowButton: RowButton,
): void {
  const model = signModel(state);
  body.append(el("hud-empty", "Signs: stir something near him and he finds it as his own. It costs focus, not strain."));
  if (model.targets.length === 0) {
    body.append(el("hud-row-sub", model.blocked ?? "Nothing near him the voice can stir."));
    return;
  }
  if (model.blocked) body.append(el("hud-row-sub", `Not now: ${model.blocked}.`));
  for (const target of model.targets) {
    const row = el("hud-row", "", "div");
    const where = target.count > 1
      ? `${target.label} (${target.count} near), nearest ${distanceText(target.tiles)}`
      : `${target.label}, ${distanceText(target.tiles)}`;
    row.append(el("hud-row-main", `${where} \u2014 ${target.flavour}`, "span"));
    row.append(rowButton("Stir", () => onCommand({ kind: "sign", target: target.id }), target.reason !== null));
    body.append(row);
    if (target.reason && !model.blocked) body.append(el("hud-row-sub", `${target.label}: ${target.reason}.`));
  }
}
