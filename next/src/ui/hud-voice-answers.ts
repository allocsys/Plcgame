// Answers section of the Voice sheet: the other voice (rival) and the
// hunter (purger). Each shows only once the player knows of it, except
// the rival setting, which is always there. The sim re-validates every
// command.
import type { Command } from "../sim/commands.ts";
import type { SimState } from "../sim/state.ts";
import { purgerModel } from "./purger-model.ts";
import { rivalModel } from "./rival-model.ts";
import type { AnswerOption } from "./rival-model.ts";

type RowButton = (label: string, onClick: () => void, disabled?: boolean) => HTMLButtonElement;

function el(className: string, text: string, tag: "div" | "p" | "span" = "p"): HTMLElement {
  const node = document.createElement(tag);
  node.className = className;
  node.textContent = text;
  return node;
}

function renderOptions(
  body: HTMLElement, options: AnswerOption[], onCommand: (command: Command) => void, rowButton: RowButton,
): void {
  for (const option of options) {
    const row = el("hud-row", "", "div");
    row.append(el("hud-row-main", `${option.label} \u2014 ${option.info}`, "span"));
    row.append(rowButton(option.active ? "Chosen" : "Do it", () => onCommand(option.command), option.reason !== null));
    body.append(row);
    if (option.reason !== null && !option.active) body.append(el("hud-row-sub", `${option.label}: ${option.reason}.`));
  }
}

export function renderAnswers(
  body: HTMLElement,
  state: SimState,
  onCommand: (command: Command) => void,
  rowButton: RowButton,
): void {
  const rival = rivalModel(state);
  const setting = el("hud-row", "", "div");
  setting.append(el("hud-row-main", rival.setting.label, "span"));
  const toggle = rowButton(rival.on ? "Turn off" : "Turn on", () => {
    if (rival.setting.warn !== null && !toggle.dataset.armed) {
      toggle.dataset.armed = "1";
      toggle.textContent = "Send it away?";
    } else {
      onCommand(rival.setting.command);
    }
  });
  setting.append(toggle);
  body.append(setting);
  if (rival.on && rival.options.length > 0) {
    body.append(el("hud-empty", `Another voice whispers (level ${rival.level}). It holds its host ${rival.hold} of 3.`));
    if (rival.agenda !== null) body.append(el("hud-row-sub", rival.agenda));
    renderOptions(body, rival.options, onCommand, rowButton);
  } else if (rival.on && rival.gone) {
    body.append(el("hud-row-sub", "The other voice is gone."));
  } else if (rival.on && !rival.known) {
    body.append(el("hud-row-sub", "Nothing yet gives it away."));
  }
  const purger = purgerModel(state);
  if (!purger.known) return;
  const percent = Math.round(purger.heat * 100);
  body.append(el("hud-empty", `${purger.hunter} hunts the voice's carriers (${percent}% of the way to a purge). ${purger.stage}`));
  renderOptions(body, purger.options, onCommand, rowButton);
  if (purger.purged > 0) body.append(el("hud-row-sub", `Carriers torn out so far: ${purger.purged}.`));
}
