// Craft sheet (UI redesign): tabs on top (Camp / Build / Tools / Items /
// Rescue, each with a count of what is ready), then per tab three
// sections: Ready now (with its button), Missing something (red chips or
// the sim's own reason, no button) and a collapsed Not thought of yet.
import type { Command } from "../sim/commands.ts";
import { isPlaceable } from "../sim/place.ts";
import { tabsFor } from "./craft-tabs.ts";
import type { CraftGroup, CraftRow } from "./craft-model.ts";
import { craftSections, isShort, readyCounts } from "./craft-sections.ts";
import { iconNode } from "./hud-icons.ts";

export interface CraftView {
  tab: CraftGroup;
}

// Old play: the voice makes nothing itself, every row plants a
// thought in the host's head. New play (plan.md section 18): your
// hands make it, and a building is placed first.
export const INSPIRE_LABEL = "Inspire";

export function craftButtonLabel(recipe: string, newPlay = false): string {
  if (!newPlay) return INSPIRE_LABEL;
  return isPlaceable(recipe) ? "Place" : "Make";
}

// Whether each folded list is open. Kept here so a rebuild of the sheet
// keeps the player's choice.
const foldOpen: Record<"unthought" | "unseen", boolean> = { unthought: false, unseen: false };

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
  row: CraftRow, heroId: number, onCommand: (command: Command) => void, newPlay: boolean,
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
  div.append(iconNode(row.recipe, row.knowing), main);
  if (row.ready) {
    const button = el("button", "hud-row-btn", craftButtonLabel(row.recipe, newPlay));
    button.type = "button";
    button.addEventListener("click", () =>
      onCommand({ kind: "craft", actor: heroId, recipe: row.recipe }));
    div.append(button);
  }
  return div;
}

// A row the voice has not understood yet: placeholder or name only, no
// recipe and no button (CRAFT-UNKNOWN-3).
function hiddenRow(row: CraftRow): HTMLElement {
  const div = el("div", `hud-row hud-craft-row hud-craft-hidden ${row.knowing ?? "unknown"}`);
  const main = el("span", "hud-row-main");
  main.append(el("span", "hud-craft-name hud-craft-dim", row.name));
  if (row.note) main.append(el("span", "hud-row-sub", row.note));
  div.append(iconNode(row.recipe, row.knowing), main);
  return div;
}

function foldSummary(id: "unthought" | "unseen", rows: CraftRow[]): string {
  if (id === "unthought") {
    return `${rows.length} recipe${rows.length === 1 ? "" : "s"}. Ideas come as he lives it.`;
  }
  const glimpsed = rows.filter((row) => row.knowing === "glimpsed").length;
  const things = `${rows.length} thing${rows.length === 1 ? "" : "s"}`;
  return `${things}${glimpsed ? `, ${glimpsed} glimpsed` : ""}. Watch him work.`;
}

// A collapsed list under its own head: Not thought of yet (names only) or
// Not yet understood (what the voice has not learned).
function foldSection(
  id: "unthought" | "unseen", title: string, rows: CraftRow[],
): HTMLElement[] {
  const head = el("button", "hud-craft-fold");
  head.type = "button";
  const text = el("span", "hud-craft-fold-text");
  text.append(el("span", "hud-craft-fold-title", title), el("span", "hud-row-sub", foldSummary(id, rows)));
  head.append(text, el("span", "hud-vgroup-chev"));
  const body = el("div", "hud-craft-unthought");
  for (const row of rows) {
    body.append(id === "unseen" ? hiddenRow(row) : el("p", "hud-craft-name hud-craft-dim", row.name));
  }
  const sync = (): void => {
    head.setAttribute("aria-expanded", String(foldOpen[id]));
    body.hidden = !foldOpen[id];
  };
  head.addEventListener("click", () => { foldOpen[id] = !foldOpen[id]; sync(); });
  sync();
  return [head, body];
}

export function renderCraftSheet(
  body: HTMLElement,
  rows: CraftRow[],
  view: CraftView,
  heroId: number,
  onCommand: (command: Command) => void,
  onTab: (tab: CraftGroup) => void,
  newPlay = false,
): void {
  const counts = readyCounts(rows);
  const groups = tabsFor(rows);
  if (!groups.some((g) => g.id === view.tab)) view.tab = groups[0]!.id;
  const tabs = el("div", `hud-craft-tabs${groups.length > 5 ? " many" : ""}`);
  for (const group of groups) {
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
    if (section.id === "unthought" || section.id === "unseen") {
      list.append(...foldSection(section.id, section.title, section.rows));
      continue;
    }
    list.append(el("p", "hud-craft-heading", section.title));
    for (const row of section.rows) list.append(craftRow(row, heroId, onCommand, newPlay));
  }
  body.replaceChildren(tabs, list);
}
