// Dog section: send the carrier dog to something near, and he points at
// what he finds. Drawn on the Voice sheet, and in the adrift panel while
// the voice rides in him (sheets are hidden then). The sim re-validates.
import type { Command } from "../sim/commands.ts";
import type { SimState } from "../sim/state.ts";
import { dogModel } from "./dog-model.ts";
import type { DogModel } from "./dog-model.ts";

type RowButton = (label: string, onClick: () => void, disabled?: boolean) => HTMLButtonElement;

function el(className: string, text: string, tag: "div" | "p" | "span" = "p"): HTMLElement {
  const node = document.createElement(tag);
  node.className = className;
  node.textContent = text;
  return node;
}

export function renderDogModel(
  body: HTMLElement,
  model: DogModel,
  onCommand: (command: Command) => void,
  rowButton: RowButton,
): void {
  if (!model.visible) return;
  if (!model.carrier) {
    body.append(el("hud-empty", `A thread of the voice is taking hold in ${model.name}.`));
    return;
  }
  body.append(el("hud-empty",
    `${model.name} hears the voice. Send him to something and he points at what he finds: ` +
    `${model.cost} focus, no strain, no suspicion.`));
  if (model.away) body.append(el("hud-row-sub", `${model.name} is away on an errand.`));
  else if (model.reason) body.append(el("hud-row-sub", `Not now: ${model.reason}.`));
  if (model.options.length === 0) {
    body.append(el("hud-row-sub", `Nothing near ${model.inside ? "him" : "the host"} to send him to.`));
    return;
  }
  for (const option of model.options) {
    const row = el("hud-row", "", "div");
    row.append(el("hud-row-main", option.label, "span"));
    row.append(rowButton("Send", () => onCommand(option.command), model.reason !== null));
    body.append(row);
  }
}

export function renderDog(
  body: HTMLElement,
  state: SimState,
  onCommand: (command: Command) => void,
  rowButton: RowButton,
): void {
  renderDogModel(body, dogModel(state), onCommand, rowButton);
}
