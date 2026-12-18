// Craft sheet (todo #24, variant C): a left icon rail picks the group
// (Camp / Build / Tools / Rescue) and the right side lists its recipes,
// ready ones first. A short ingredient is a red chip with what the pack
// holds; a row refused for any other reason says why instead of Make.
import type { Command } from "../sim/commands.ts";
import { CRAFT_GROUPS } from "./craft-model.ts";
import type { CraftGroup, CraftRow } from "./craft-model.ts";
import { createRail } from "./hud-rail.ts";

export interface CraftView {
  tab: CraftGroup;
}

// Rows that act on the camp rather than make something read "Do".
const DO_RECIPES = new Set([
  "stash", "retrieve", "climb", "harvest", "collect", "flash",
  "dry", "salt", "cure", "plant",
]);

export function craftButtonLabel(recipe: string): string {
  if (recipe.startsWith("search:")) return "Search";
  if (recipe.startsWith("repair:")) return "Mend";
  return DO_RECIPES.has(recipe) ? "Do" : "Make";
}

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className: string,
  text?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

export function renderCraftSheet(
  body: HTMLElement,
  rows: CraftRow[],
  view: CraftView,
  heroId: number,
  onCommand: (command: Command) => void,
  onTab: (tab: CraftGroup) => void,
): void {
  const tabs = CRAFT_GROUPS.map((group) => ({
    id: group.id,
    label: group.label,
    glyph: group.glyph,
    badge: rows.filter((r) => r.group === group.id && r.ready).length,
  }));
  const rail = createRail(tabs, view.tab, (id) => onTab(id as CraftGroup));
  const list = el("div", "hud-split-main");
  const shown = rows.filter((row) => row.group === view.tab);
  if (!shown.length) list.append(el("p", "hud-empty", "Nothing here yet."));
  for (const row of shown) {
    const short = row.chips.some((chip) => chip.have < chip.need);
    const div = el("div", `hud-row hud-craft-row ${row.ready ? "ready" : "blocked"}`);
    const main = el("span", "hud-row-main");
    main.append(el("span", "hud-craft-name", row.name));
    if (row.chips.length) {
      const chips = el("span", "hud-chips");
      for (const chip of row.chips) {
        const miss = chip.have < chip.need;
        chips.append(el("span", `hud-chip${miss ? " short" : ""}`,
          `${chip.need} ${chip.name}${miss ? ` (${chip.have})` : ""}`));
      }
      main.append(chips);
    }
    // Missing ingredients are already told by the chips; any other
    // refusal replaces the button with the sim's own reason.
    if (!row.ready && !short && row.note) main.append(el("span", "hud-row-sub", row.note));
    div.append(main);
    if (row.ready) {
      const button = el("button", "hud-row-btn", craftButtonLabel(row.recipe));
      button.type = "button";
      button.addEventListener("click", () =>
        onCommand({ kind: "craft", actor: heroId, recipe: row.recipe }));
      div.append(button);
    }
    list.append(div);
  }
  const split = el("div", "hud-split");
  split.append(rail, list);
  body.replaceChildren(split);
}
