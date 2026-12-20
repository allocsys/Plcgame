// The glyph box of a Craft or Bag row. A thing the voice does not know
// yet gets its kind's murky glyph, drawn dark, with a question mark on it
// (CRAFT-UNKNOWN-4); everything else gets its own glyph.
import type { Knowing } from "../rules/lore.ts";
import { shownIcon } from "./lore-view.ts";

export function iconNode(id: string, k: Knowing | undefined): HTMLElement {
  const box = document.createElement("span");
  box.className = "hud-icon";
  const glyph = document.createElement("span");
  glyph.className = "hud-icon-glyph";
  glyph.textContent = shownIcon(id, k);
  box.append(glyph);
  if (k === "unknown") {
    box.classList.add("hud-icon-hidden");
    const mark = document.createElement("span");
    mark.className = "hud-icon-q";
    mark.textContent = "?";
    box.append(mark);
  }
  return box;
}
