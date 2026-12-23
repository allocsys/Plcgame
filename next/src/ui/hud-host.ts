// The Host pane in the Voice sheet: who the voice is riding, his state at
// a glance (ui/host-model.ts) and a few thoughts to send him
// (ui/thought-model.ts). DOM only.
import type { Command } from "../sim/commands.ts";
import type { SimState } from "../sim/state.ts";
import { hostModel } from "./host-model.ts";
import { needBars } from "./model.ts";
import { thoughtModel } from "./thought-model.ts";

function el(tag: "div" | "p" | "span", className: string, text?: string): HTMLElement {
  const node = document.createElement(tag);
  node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function button(className: string, text: string, onClick: () => void): HTMLButtonElement {
  const node = document.createElement("button");
  node.type = "button";
  node.className = className;
  node.textContent = text;
  node.addEventListener("click", onClick);
  return node;
}

export function renderHost(
  body: HTMLElement,
  state: SimState,
  onCommand: (command: Command) => void,
  onMore: () => void,
): void {
  const model = hostModel(state);
  const host = state.actors[0];
  if (!model.hasHost || !host) {
    body.append(el("p", "hud-empty", "The voice has no host right now."));
    return;
  }
  const who = el("div", "hud-card");
  who.append(
    el("div", "hud-host-name", model.name),
    el("div", "hud-host-doing", `${model.doing} \u00b7 ${model.mood} \u00b7 ${model.year}`),
    el("p", "hud-host-says", model.voice),
  );
  if (model.effects.length > 0) who.append(el("p", "hud-row-sub", `Feeling ${model.effects.join(", ")}`));
  if (model.path) who.append(el("p", "hud-row-sub", model.path));

  const needs = el("div", "hud-card");
  for (const bar of needBars(host.needs)) {
    const line = el("div", "hud-need");
    const track = el("span", "hud-need-track");
    const fill = el("span", `hud-need-fill hud-need-${bar.id}`);
    fill.style.width = `${Math.round(bar.value)}%`;
    track.append(fill);
    line.classList.toggle("low", bar.state !== "ok");
    line.append(el("span", "hud-need-label", bar.label), track);
    needs.append(line);
  }

  body.append(who, needs, el("div", "hud-host-send", "Send a thought"));
  body.append(el("p", "hud-row-sub", model.pending ?? `${model.open.label}. ${model.open.hint}`));
  const thoughts = thoughtModel(state);
  if (thoughts.length === 0 && host.asleep) body.append(el("p", "hud-row-sub", "He is asleep."));
  thoughts.forEach((thought, i) => {
    const send = button("hud-thought", thought.label, () => onCommand(thought.command));
    if (i === 0 && thought.why !== null) {
      send.classList.add("best");
      send.prepend(el("span", "hud-thought-why", `Best now \u00b7 ${thought.why}`));
    }
    body.append(send);
  });
  body.append(button("hud-thought more", "More thoughts \u203a", onMore));
}
