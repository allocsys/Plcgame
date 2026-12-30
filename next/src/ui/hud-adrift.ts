// Host-pick panel (plan.md 8a, "Host death"): shown while the voice is
// adrift. Model in ui/adrift-model.ts; this file only renders and
// sends the `leap` command through the HUD callback.
import type { Command } from "../sim/commands.ts";
import type { SimState } from "../sim/state.ts";
import { adriftModel } from "./adrift-model.ts";
import { renderDogModel } from "./hud-voice-dog.ts";
import "./hud-adrift.css";

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K, className: string, text?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

export interface AdriftPanel {
  element: HTMLElement;
  update(state: SimState): void;
}

export function createAdriftPanel(onCommand: (command: Command) => void): AdriftPanel {
  const root = el("div", "hud-escape hud-adrift");
  const panel = el("div", "hud-escape-panel");
  panel.hidden = true;
  root.append(panel);
  let signature = "";
  let lastKey = -1;
  function update(state: SimState): void {
    // The HUD root (this panel's parent) carries the mode class the css keys on.
    root.parentElement?.classList.toggle("adrift", state.parasite.adrift !== null);
    if (!state.parasite.adrift) {
      if (signature !== "") { signature = ""; panel.hidden = true; panel.replaceChildren(); }
      return;
    }
    // Throttle: at most one rebuild check per sim-second (perf gate).
    const key = Math.floor(state.step / 20);
    if (key === lastKey) return;
    lastKey = key;
    const model = adriftModel(state);
    const sig = model ? JSON.stringify(model) : "";
    if (sig === signature) return;
    signature = sig;
    const scrollTop = panel.scrollTop;
    panel.replaceChildren();
    if (!model) { panel.hidden = true; return; }
    panel.hidden = false;
    panel.append(el("p", "hud-empty", `${model.title}. ${model.line}${model.hoursLeft === null ? "" : ` (${model.hoursLeft}h left)`}`));
    if (model.lifeboat) {
      panel.append(el("p", "hud-row-sub",
        `The voice rides in ${model.lifeboat.name}. He is its lifeboat: the window is longer, ` +
        "and a leap reaches from where he stands."));
    }
    for (const option of model.options) {
      const row = el("div", "hud-row");
      const main = el("span", "hud-row-main", `${option.name} — ${option.ok ? option.odds : "out of reach"}`);
      main.append(el("span", "hud-row-sub", ` ${option.note}`));
      const btn = el("button", "hud-row-btn", "Leap");
      btn.type = "button";
      btn.disabled = !option.ok;
      btn.addEventListener("click", () => onCommand({ kind: "leap", target: option.id }));
      row.append(main, btn);
      panel.append(row);
    }
    if (model.lifeboat) {
      renderDogModel(panel, model.lifeboat, onCommand, (label, onClick, disabled = false) => {
        const send = el("button", "hud-row-btn", label);
        send.type = "button";
        send.disabled = disabled;
        send.addEventListener("click", onClick);
        return send;
      });
    }
    panel.scrollTop = scrollTop;
  }
  return { element: root, update };
}
