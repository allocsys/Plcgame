// Direct remnants (clock, vitals ring, need bars, mind gauge,
// party strip, action row): scenario-only chrome. Colony play
// never builds or updates these -- colony bar/cards/inspector
// carry clock, needs and people, and the host panel carries the
// voice. ?scenario= states have no colony chrome, so the pieces
// stay alive there (adrift included: hud-adrift.css hides the
// host-bound ones and keeps clock + party strip).
import type { Command } from "../sim/commands.ts";
import type { SimState } from "../sim/state.ts";
import { actionModel, clockModel, needBars } from "./model.ts";
import { createMindGauge } from "./hud-mind.ts";
import { partyStripSignature, renderPartyStrip } from "./hud-party.ts";
import { createVitals } from "./hud-vitals.ts";
import "./hud-mind.css";
import "./hud-party.css";

export interface DirectHud {
  elements: HTMLElement[];
  update(state: SimState, timeScale: number): void;
  pulseMind(): void;
}

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K, className: string, text?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

const RING_R = 13;
const RING_C = 2 * Math.PI * RING_R;

export function createDirectHud(
  heroId: () => number,
  onCommand: (command: Command) => void,
  openParty: () => void,
  onMindTap: (line: string) => void,
): DirectHud {
  // Top line + need bars. The portrait ring is the only always-on
  // vitals mark: a tap opens the labelled bars.
  const needs = el("div", "hud-needs");
  needs.addEventListener("click", () => needs.classList.remove("open"));
  const vitals = createVitals(() => needs.classList.toggle("open"));
  const top = el("div", "hud-top");
  const clock = el("div", "hud-clock");
  const mind = createMindGauge(onMindTap);
  top.append(vitals.element, clock, mind.element);
  const barFills = new Map<string, HTMLElement>();
  const barRows = new Map<string, HTMLElement>();
  for (const bar of needBars({ hunger: 0, thirst: 0, warmth: 0, energy: 0, hp: 0, maxHp: 1 })) {
    const row = el("div", "hud-need");
    row.title = bar.label;
    const track = el("span", "hud-need-track");
    const fill = el("span", "hud-need-fill");
    track.append(fill);
    row.append(el("span", "hud-need-label", bar.label), track);
    needs.append(row);
    barFills.set(bar.id, fill);
    barRows.set(bar.id, row);
  }
  // Party strip on the left edge, under the need bars (12.15).
  const partyStrip = el("div", "hud-party");
  partyStrip.hidden = true;
  // Current action above the bottom bar, with its progress ring.
  const actionRow = el("div", "hud-action");
  const ring = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  ring.setAttribute("class", "hud-ring");
  ring.setAttribute("viewBox", "0 0 32 32");
  const ringBg = document.createElementNS("http://www.w3.org/2000/svg", "circle");
  const ringFg = document.createElementNS("http://www.w3.org/2000/svg", "circle");
  for (const circle of [ringBg, ringFg]) {
    circle.setAttribute("cx", "16");
    circle.setAttribute("cy", "16");
    circle.setAttribute("r", String(RING_R));
  }
  ringBg.setAttribute("class", "hud-ring-bg");
  ringFg.setAttribute("class", "hud-ring-fg");
  ringFg.style.strokeDasharray = String(RING_C);
  ringFg.style.strokeDashoffset = String(RING_C);
  ring.append(ringBg, ringFg);
  const actionLabel = el("span", "hud-action-label");
  const stopButton = el("button", "hud-pill hud-stop", "Stop");
  stopButton.type = "button";
  stopButton.addEventListener("click", () =>
    onCommand({ kind: "stop", actor: heroId() }));
  actionRow.append(ring, actionLabel, stopButton);

  let clockText = "";
  let partyText = "";
  let actionText = "";
  // Rendered-value caches: update() writes DOM only on change, so a
  // steady HUD costs no style/layout work between frames (perf gate).
  const barCache = new Map<string, string>();
  let ringCache = -1;
  function update(state: SimState, timeScale: number): void {
    const hero = state.actors[0];
    const model = clockModel(state.step, timeScale, state.seed);
    const text = `Day ${model.day} · ${model.time} · ${model.weather}` +
      (model.speedMark ? ` · ${model.speedMark}` : "");
    if (text !== clockText) {
      clockText = text;
      clock.textContent = text;
      clock.classList.toggle("fast", model.speedMark !== null);
    }
    if (hero) {
      const bars = needBars(hero.needs);
      vitals.set(bars);
      mind.set(hero.mind.strain, hero.mind.suspicion);
      mind.setFocus(state.parasite.focus, state.parasite.level);
      for (const bar of bars) {
        const rendered = `${Math.round(bar.value)}|${bar.state}`;
        if (barCache.get(bar.id) === rendered) continue;
        barCache.set(bar.id, rendered);
        const fill = barFills.get(bar.id);
        const row = barRows.get(bar.id);
        if (fill) fill.style.width = `${Math.round(bar.value)}%`;
        if (row) row.dataset.state = bar.state;
      }
      const action = actionModel(hero);
      const label = action?.label ?? "";
      const actionKey = `${label}|${action?.canStop}|${action?.sleeping}|${hero.asleep}|${hero.dead}`;
      if (actionKey !== actionText) {
        actionText = actionKey;
        actionLabel.textContent = label;
        actionLabel.title = label;
        actionRow.classList.toggle("idle", action === null);
        ring.style.visibility = action?.progress != null ? "visible" : "hidden";
        stopButton.hidden = !(action?.canStop);
        stopButton.textContent = action?.sleeping ? "Wake" : "Stop";
      }
      if (action?.progress != null && Math.abs(action.progress - ringCache) > 0.005) {
        ringCache = action.progress;
        ring.style.visibility = "visible";
        ringFg.style.strokeDashoffset = String(RING_C * (1 - action.progress));
      }
    }
    const partySig = partyStripSignature(state);
    if (partySig !== partyText) {
      partyText = partySig;
      renderPartyStrip(partyStrip, state, openParty);
    }
  }
  return {
    elements: [top, needs, partyStrip, actionRow],
    update,
    pulseMind: () => mind.pulse(),
  };
}
