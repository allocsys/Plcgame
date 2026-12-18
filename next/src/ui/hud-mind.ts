// Mind gauge (plan.md P4): strain as a head that aches, suspicion as an
// eye that opens as he gets closer to noticing the voice. No numbers
// (open question 1). Hidden while there is nothing to show, so a game
// without nudges never sees it. DOM only.
import { stageOf, strainBand } from "../rules/mind.ts";
import type { StrainBand } from "../rules/mind.ts";

const SVG_NS = "http://www.w3.org/2000/svg";

export interface MindGauge {
  readonly element: HTMLElement;
  set(strain: number, suspicion: number): void;
}

// Eye opening by stage 1..4: shut line, slit, half, wide.
const EYE_OPEN: Readonly<Record<number, number>> = { 1: 0, 2: 1.5, 3: 3.5, 4: 5.5 };
const BAND_LABEL: Readonly<Record<StrainBand, string>> = {
  clear: "clear", headache: "a headache", pounding: "a pounding head", refusing: "too strained to listen",
};
const STAGE_LABEL: Readonly<Record<number, string>> = {
  1: "unaware", 2: "uneasy", 3: "suspicious", 4: "knows",
};

function node(name: string, attrs: Record<string, string>): SVGElement {
  const made = document.createElementNS(SVG_NS, name);
  for (const [key, value] of Object.entries(attrs)) made.setAttribute(key, value);
  return made;
}

export interface GaugeModel { band: StrainBand; stage: number; quiet: boolean; title: string }

// What the gauge shows for a strain and suspicion reading (no numbers).
export function gaugeModel(strain: number, suspicion: number): GaugeModel {
  const band = strainBand(strain);
  const stage = stageOf(suspicion);
  return {
    band, stage, quiet: band === "clear" && stage === 1,
    title: `${BAND_LABEL[band]}; he feels ${STAGE_LABEL[stage] ?? "unaware"}`,
  };
}

export function createMindGauge(): MindGauge {
  const element = document.createElement("div");
  element.className = "hud-mind";
  element.hidden = true;
  const head = document.createElement("span");
  head.className = "hud-mind-head";
  head.append("\u223f"); // a small wave: pressure
  const eye = node("svg", { viewBox: "0 0 24 14", class: "hud-mind-eye" });
  const lid = node("ellipse", { cx: "12", cy: "7", rx: "10", ry: "0.8", class: "hud-mind-lid" });
  const pupil = node("circle", { cx: "12", cy: "7", r: "2.2", class: "hud-mind-pupil" });
  eye.append(lid, pupil);
  element.append(head, eye);

  let signature = "";
  return {
    element,
    set(strain, suspicion) {
      const { band, stage, quiet, title } = gaugeModel(strain, suspicion);
      const next = `${band}|${stage}`;
      if (next === signature) return;
      signature = next;
      element.hidden = quiet;
      head.dataset.band = band;
      head.hidden = band === "clear";
      eye.style.display = stage === 1 ? "none" : "";
      lid.setAttribute("ry", String(Math.max(0.8, EYE_OPEN[stage] ?? 0)));
      pupil.style.opacity = stage >= 3 ? "1" : "0";
      element.dataset.stage = String(stage);
      element.title = title;
      element.setAttribute("aria-label", element.title);
    },
  };
}
