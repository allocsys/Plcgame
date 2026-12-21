// The era card over the game (ERA-4). One tap closes it; the Log keeps the
// same words. DOM only.
import type { EraCardModel } from "./era-card-model.ts";

export function eraCardBody(model: EraCardModel): HTMLElement {
  const card = document.createElement("div");
  card.className = "hud-era-card";
  const add = (tag: "h2" | "p", className: string, text: string): void => {
    const node = document.createElement(tag);
    node.className = className;
    node.textContent = text;
    card.append(node);
  };
  add("h2", "hud-era-title", model.title);
  add("p", "hud-era-year", model.year);
  for (const line of model.lines) add("p", "hud-era-line", line);
  return card;
}

export function showEraCard(model: EraCardModel): void {
  const veil = document.createElement("div");
  veil.className = "hud-era-veil";
  const card = eraCardBody(model);
  const close = document.createElement("button");
  close.type = "button";
  close.className = "hud-era-close";
  close.textContent = "Wake";
  close.addEventListener("click", () => veil.remove());
  card.append(close);
  veil.append(card);
  document.body.append(veil);
}
