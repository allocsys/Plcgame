// Portrait ring (todo #12): the five vitals as ring segments around one
// round button at the top left. Each segment is a short arc that fills
// with its need and turns red when low. DOM only; the caller decides
// what a tap does (open the labelled bars). Recentering the camera is a
// double-tap on the map, not a button here.
import type { NeedBar } from "./model.ts";

const SVG_NS = "http://www.w3.org/2000/svg";
const R = 26;
const SLOTS = 5;
const SLOT = (2 * Math.PI * R) / SLOTS;
const SEG = SLOT - 5;
const GAP_TAIL = SLOT * SLOTS;

export interface Vitals {
  readonly element: HTMLButtonElement;
  set(bars: NeedBar[]): void;
}

function arc(index: number, className: string): SVGCircleElement {
  const node = document.createElementNS(SVG_NS, "circle");
  node.setAttribute("class", className);
  node.setAttribute("cx", "32");
  node.setAttribute("cy", "32");
  node.setAttribute("r", String(R));
  node.setAttribute("transform", `rotate(${-90 + index * (360 / SLOTS)} 32 32)`);
  return node;
}

export function createVitals(onTap: () => void): Vitals {
  const element = document.createElement("button");
  element.className = "hud-vitals";
  element.type = "button";
  element.setAttribute("aria-label", "Vitals");
  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("viewBox", "0 0 64 64");
  const fills: SVGCircleElement[] = [];
  for (let i = 0; i < SLOTS; i += 1) {
    const track = arc(i, "hud-vitals-track");
    track.style.strokeDasharray = `${SEG} ${GAP_TAIL}`;
    const fill = arc(i, "hud-vitals-fill");
    fill.style.strokeDasharray = `0 ${GAP_TAIL}`;
    svg.append(track, fill);
    fills.push(fill);
  }
  const core = document.createElement("span");
  core.className = "hud-vitals-core";
  element.append(svg, core);
  element.addEventListener("click", onTap);

  let signature = "";
  return {
    element,
    set(bars) {
      const next = bars.map((bar) => `${Math.round(bar.value)}|${bar.state}`).join(",");
      if (next === signature) return;
      signature = next;
      bars.slice(0, SLOTS).forEach((bar, i) => {
        const fill = fills[i];
        if (!fill) return;
        fill.style.strokeDasharray = `${(SEG * bar.value) / 100} ${GAP_TAIL}`;
        fill.dataset.state = bar.state;
      });
    },
  };
}
