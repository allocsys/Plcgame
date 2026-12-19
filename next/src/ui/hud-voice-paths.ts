// Paths section of the Voice sheet: one pick per tier at levels 3, 6 and 9.
// A pick lasts until a rebirth, so choosing takes a second tap to confirm.
// The sim re-validates every command.
import type { Command } from "../sim/commands.ts";
import type { SimState } from "../sim/state.ts";
import { BRANCH_LABEL, pathModel } from "./path-model.ts";

type RowButton = (label: string, onClick: () => void, disabled?: boolean) => HTMLButtonElement;

function el(className: string, text: string, tag: "div" | "p" | "span" = "p"): HTMLElement {
  const node = document.createElement(tag);
  node.className = className;
  node.textContent = text;
  return node;
}

export function renderPaths(
  body: HTMLElement,
  state: SimState,
  onCommand: (command: Command) => void,
  rowButton: RowButton,
): void {
  const model = pathModel(state);
  const open = model.tiers.filter((t) => t.open);
  if (open.length === 0) {
    body.append(el("hud-empty", `Paths: the voice walks its first path at level ${model.nextLevel ?? 3}.`));
    return;
  }
  body.append(el("hud-empty",
    "Paths: one per tier, kept from host to host. A path picked in several tiers stacks. " +
    "It changes only after a rebirth (the host's death or a leap)."));
  if (model.respec) body.append(el("hud-row-sub", "A rebirth has earned one change: a picked path may be swapped."));
  for (const tier of open) {
    const picked = tier.picked ? BRANCH_LABEL[tier.picked] : "not chosen yet";
    body.append(el("hud-row-sub", `Level ${tier.level} path: ${picked}.`));
    for (const option of tier.options) {
      const row = el("hud-row", "", "div");
      row.append(el("hud-row-main", `${option.label} \u2014 ${option.info}`, "span"));
      const button = rowButton(option.active ? "Walking" : "Choose", () => {
        if (button.dataset.armed) {
          onCommand(option.command);
        } else {
          button.dataset.armed = "1";
          button.textContent = "Walk it?";
        }
      }, option.reason !== null);
      row.append(button);
      body.append(row);
    }
  }
  if (model.nextLevel !== null) body.append(el("hud-row-sub", `The next path opens at level ${model.nextLevel}.`));
}
