// Discovery sheet (plan.md section 8): shown while the host waits
// for an answer. Model in ui/discovery-model.ts; this file only
// renders and sends the `discover` command through the HUD callback.
import type { Command } from "../sim/commands.ts";
import type { SimState } from "../sim/state.ts";
import { discoveryModel } from "./discovery-model.ts";

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K, className: string, text?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

export interface DiscoveryPanel {
  element: HTMLElement;
  // True while he waits for an answer, even when suppressed by
  // another panel (panels replace, never stack: hud.ts).
  update(state: SimState, suppressed?: boolean): boolean;
}

export function createDiscoveryPanel(
  heroId: () => number,
  onCommand: (command: Command) => void,
): DiscoveryPanel {
  const root = el("div", "hud-escape hud-discovery");
  const panel = el("div", "hud-escape-panel");
  panel.hidden = true;
  root.append(panel);
  let signature = "";
  let lastKey = -1;
  let present = false;
  function update(state: SimState, suppressed = false): boolean {
    const hero = state.actors[0];
    if (!hero || hero.mind.discovery.open === null) {
      if (signature !== "") { signature = ""; panel.replaceChildren(); }
      present = false; panel.hidden = true;
      return false;
    }
    // Throttle: at most one rebuild check per sim-second (perf
    // gate); suppression still applies on every call.
    const key = Math.floor(state.step / 20);
    if (key !== lastKey) {
      lastKey = key;
      const model = discoveryModel(state);
      const sig = model ? JSON.stringify(model) : "";
      if (sig !== signature) {
        signature = sig;
        present = model !== null;
        // Live repaint (hours ticking down) preserves scroll.
        const scrollTop = panel.scrollTop;
        panel.replaceChildren();
        if (model) render(model);
        panel.scrollTop = scrollTop;
      }
    }
    panel.hidden = !present || suppressed;
    return present;
  }
  function render(model: NonNullable<
    ReturnType<typeof discoveryModel>>): void {
    panel.append(el("p", "hud-empty", `${model.title}. ${model.line} (${model.hoursLeft}h left)`));
    for (const option of model.options) {
      const row = el("div", "hud-row");
      const main = el("span", "hud-row-main", `${option.label} — ${option.ok ? option.odds : "not now"}`);
      main.append(el("span", "hud-row-sub", option.ok ? ` ${option.blurb}` : ` ${option.reason ?? ""}`));
      const btn = el("button", "hud-row-btn", "Try");
      btn.type = "button";
      btn.disabled = !option.ok;
      btn.addEventListener("click", () =>
        onCommand({ kind: "discover", actor: heroId(), approach: option.approach }));
      row.append(main, btn);
      panel.append(row);
    }
  }
  return { element: root, update };
}
