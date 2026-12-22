// Mind gauge (plan.md P4): strain as a head that aches, suspicion as an
// eye that opens as he gets closer to noticing the voice. No numbers
// (open question 1). Hidden while there is nothing to show, so a game
// without nudges never sees it. DOM only.
import { focusCap } from "../rules/focus.ts";
import { stageOf, strainBand } from "../rules/mind.ts";
import type { StrainBand } from "../rules/mind.ts";

const SVG_NS = "http://www.w3.org/2000/svg";

export interface MindGauge {
  readonly element: HTMLElement;
  set(strain: number, suspicion: number): void;
  // The voice's own pool (P7d-1): a thin bar that shows only while it is
  // not full, so a game that never spends focus never sees it.
  setFocus(focus: number, level: number): void;
  // A short glow when he grows warier (PUI-4).
  pulse(): void;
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

const BAND_SHORT: Readonly<Record<StrainBand, string>> = {
  clear: "", headache: "Headache", pounding: "Pounding head", refusing: "Can't listen",
};
const STAGE_SHORT: Readonly<Record<number, string>> = {
  1: "", 2: "Uneasy", 3: "Suspicious", 4: "Knows",
};

// The words beside the symbols, so the chip needs no guessing.
export function gaugeText(band: StrainBand, stage: number): string {
  return [BAND_SHORT[band], STAGE_SHORT[stage] ?? ""].filter((part) => part !== "").join(" \u00b7 ");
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

export interface FocusModel { share: number; shown: boolean; title: string }

// The focus bar for a pool and a level: a share 0..1 of the cap, hidden
// while the pool is full. The label carries no numbers.
export function focusModel(focus: number, level: number): FocusModel {
  const cap = focusCap(level);
  const share = cap > 0 ? Math.min(1, Math.max(0, focus / cap)) : 0;
  const shown = share < 1;
  const title = share <= 0 ? "focus spent" : share < 0.34 ? "focus low" : "focus recovering";
  return { share, shown, title };
}

// What the chip's marks mean, said when it is tapped. No numbers.
export function gaugeHelp(band: StrainBand, stage: number, focusShown: boolean): string {
  return [
    `Strain: ${BAND_LABEL[band]}.`,
    `Suspicion: he ${stage === 4 ? "knows" : `is ${STAGE_LABEL[stage] ?? "unaware"}`}.`,
    focusShown ? "Focus: the voice's own strength, refilling." : "",
  ].filter((part) => part !== "").join(" ");
}

export function createMindGauge(onTap: (line: string) => void): MindGauge {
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
  const focusTrack = document.createElement("span");
  focusTrack.className = "hud-mind-focus";
  const focusLabel = document.createElement("span");
  focusLabel.className = "hud-mind-text";
  focusLabel.textContent = "Focus";
  focusLabel.hidden = true;
  const focusFill = document.createElement("span");
  focusFill.className = "hud-mind-focus-fill";
  focusTrack.append(focusFill);
  focusTrack.hidden = true;
  const text = document.createElement("span");
  text.className = "hud-mind-text";
  element.append(head, eye, text, focusLabel, focusTrack);
  let shown: { band: StrainBand; stage: number } = { band: "clear", stage: 1 };
  element.addEventListener("click", () => onTap(gaugeHelp(shown.band, shown.stage, !focusTrack.hidden)));

  element.addEventListener("animationend", () => element.classList.remove("pulse"));
  let signature = "";
  let quietNow = true;
  let focusQuiet = true;
  let focusSignature = "";
  return {
    element,
    set(strain, suspicion) {
      const { band, stage, quiet, title } = gaugeModel(strain, suspicion);
      const next = `${band}|${stage}`;
      if (next === signature) return;
      signature = next;
      quietNow = quiet;
      shown = { band, stage };
      element.hidden = quietNow && focusQuiet;
      head.dataset.band = band;
      text.textContent = gaugeText(band, stage);
      head.hidden = band === "clear";
      eye.style.display = stage === 1 ? "none" : "";
      lid.setAttribute("ry", String(Math.max(0.8, EYE_OPEN[stage] ?? 0)));
      pupil.style.opacity = stage >= 3 ? "1" : "0";
      element.dataset.stage = String(stage);
      element.title = title;
      element.setAttribute("aria-label", element.title);
    },
    setFocus(focus, level) {
      const model = focusModel(focus, level);
      const next = `${Math.round(model.share * 20)}|${model.shown}`;
      if (next === focusSignature) return;
      focusSignature = next;
      focusQuiet = !model.shown;
      focusTrack.hidden = focusQuiet;
      focusLabel.hidden = focusQuiet;
      element.hidden = quietNow && focusQuiet;
      focusFill.style.width = `${Math.round(model.share * 100)}%`;
      focusTrack.title = model.title;
    },
    pulse() {
      element.classList.remove("pulse");
      void element.offsetWidth; // restart the animation
      element.classList.add("pulse");
    },
  };
}
