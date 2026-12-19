// Craft sheet (UI redesign): tabs on top (Camp / Build / Tools / Items /
// Rescue, each with a count of what is ready), then per tab three
// sections: Ready now (with its button), Missing something (red chips or
// the sim's own reason, no button) and a collapsed Not thought of yet.
import type { Command } from "../sim/commands.ts";
import { CRAFT_GROUPS } from "./craft-model.ts";
import type { CraftGroup, CraftRow } from "./craft-model.ts";
import { craftSections, isShort, readyCounts } from "./craft-sections.ts";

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

// Whether the Not thought of yet list is open. Kept here so a rebuild of
// the sheet keeps the player's choice.
let unthoughtOpen = false;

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

function chipLine(row: CraftRow): HTMLElement | null {
  if (!row.chips.length) return null;
  const chips = el("span", "hud-chips");
  for (const chip of row.chips) {
    const miss = chip.have < chip.need;
    chips.append(el("span", `hud-chip${miss ? " short" : ""}`,
      `${chip.need} ${chip.name}${miss ? ` (${chip.have})` : ""}`));
  }
  return chips;
}

function craftRow(
  row: CraftRow, heroId: number, onCommand: (command: Command) => void,
): HTMLElement {
  const div = el("div", `hud-row hud-craft-row ${row.ready ? "ready" : "blocked"}`);
  const main = el("span", "hud-row-main");
  main.append(el("span", "hud-craft-name", row.name));
  const chips = chipLine(row);
  if (chips) main.append(chips);
  // Missing ingredients are already told by the chips; any other
  // refusal gives the sim's own reason in place of a button.
  if (!row.ready && !row.unthought && !isShort(row) && row.note) {
    main.append(el("span", "hud-row-sub", row.note));
  }
  div.append(main);
  if (row.ready) {
    const button = el("button", "hud-row-btn", craftButtonLabel(row.recipe));
    button.type = "button";
    button.addEventListener("click", () =>
      onCommand({ kind: "craft", actor: heroId, recipe: row.recipe }));
    div.append(button);
  }
  return div;
}

export function renderCraftSheet(
  body: HTMLElement,
  rows: CraftRow[],
  view: CraftView,
  heroId: number,
  onCommand: (command: Command) => void,
  onTab: (tab: CraftGroup) => void,
): void {
  const counts = readyCounts(rows);
  const tabs = el("div", "hud-craft-tabs");
  for (const group of CRAFT_GROUPS) {
    const tab = el("button", "hud-craft-tab");
    tab.type = "button";
    tab.classList.toggle("active", group.id === view.tab);
    tab.append(el("span", "hud-craft-tab-label", group.label));
    if (counts[group.id] > 0) tab.append(el("span", "hud-craft-badge", String(counts[group.id])));
    tab.addEventListener("click", () => onTab(group.id));
    tabs.append(tab);
  }
  const list = el("div", "hud-craft-list");
  const sections = craftSections(rows, view.tab);
  if (!sections.length) list.append(el("p", "hud-empty", "Nothing here yet."));
  for (const section of sections) {
    if (section.id === "unthought") {
      const head = el("button", "hud-craft-fold");
      head.type = "button";
      const text = el("span", "hud-craft-fold-text");
      text.append(el("span", "hud-craft-fold-title", section.title),
        el("span", "hud-row-sub", `${section.rows.length} recipe${section.rows.length === 1 ? "" : "s"}. Ideas come as he lives it.`));
      head.append(text, el("span", "hud-vgroup-chev"));
      const names = el("div", "hud-craft-unthought");
      for (const row of section.rows) names.append(el("p", "hud-craft-name hud-craft-dim", row.name));
      const sync = (): void => {
        head.setAttribute("aria-expanded", String(unthoughtOpen));
        names.hidden = !unthoughtOpen;
      };
      head.addEventListener("click", () => { unthoughtOpen = !unthoughtOpen; sync(); });
      sync();
      list.append(head, names);
      continue;
    }
    list.append(el("p", "hud-craft-heading", section.title));
    for (const row of section.rows) list.append(craftRow(row, heroId, onCommand));
  }
  body.replaceChildren(tabs, list);
}
