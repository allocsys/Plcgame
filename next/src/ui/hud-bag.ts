// Bag sheet (todo #24, variant C): the shared icon rail picks Food /
// Materials / Tools / Worn; the right side is one column of rows with
// name, a sub line (food value, uses left), the count and the use
// button. The Food tab opens with the carried-water bar and Drink.
import type { Command } from "../sim/commands.ts";
import { BAG_GROUPS } from "./model.ts";
import type { BagGroup, BagModel } from "./model.ts";
import type { LoreBagModel } from "./bag-lore.ts";
import { createRail } from "./hud-rail.ts";
import { iconNode } from "./hud-icons.ts";

export interface BagView {
  tab: BagGroup;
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

function waterRow(
  water: BagModel["water"],
  onCommand: (command: Command) => void,
  heroId: number,
): HTMLElement {
  const row = el("div", "hud-row hud-bag-water");
  const main = el("span", "hud-row-main");
  const total = water.clean + water.dirty;
  main.append(el("span", "hud-craft-name", "Carried water"));
  if (water.cap > 0) {
    const track = el("span", "hud-bag-water-track");
    const fill = el("span", "hud-bag-water-fill");
    fill.style.width = `${Math.round(Math.min(1, total / water.cap) * 100)}%`;
    track.append(fill);
    main.append(track);
  }
  main.append(el("span", "hud-row-sub",
    `${water.clean} clean \u00b7 ${water.dirty} dirty${water.cap > 0 ? ` (holds ${water.cap})` : ""}`));
  row.append(main);
  if (total > 0) {
    const drink = el("button", "hud-row-btn", "Drink");
    drink.type = "button";
    drink.addEventListener("click", () =>
      onCommand({ kind: "doAction", actor: heroId, action: "drink" }));
    row.append(drink);
  }
  return row;
}

export function renderBagSheet(
  body: HTMLElement,
  bag: LoreBagModel,
  view: BagView,
  heroId: number,
  onCommand: (command: Command) => void,
  onTab: (tab: BagGroup) => void,
): void {
  const tabs = BAG_GROUPS.map((group) => ({
    id: group.id,
    label: group.label,
    glyph: group.glyph,
    badge: bag.rows.filter((r) => r.group === group.id).length,
  }));
  const rail = createRail(tabs, view.tab, (id) => onTab(id as BagGroup));
  const list = el("div", "hud-split-main");
  if (bag.slots) list.append(el("p", "hud-empty", bag.slots));
  if (view.tab === "food") list.append(waterRow(bag.water, onCommand, heroId));
  const shown = bag.rows.filter((row) => row.group === view.tab);
  if (!shown.length) {
    list.append(el("p", "hud-empty", bag.rows.length
      ? "Nothing here." : "The bag is empty. Tap a tree, bush or rocks."));
  }
  for (const row of shown) {
    const div = el("div", "hud-row");
    const main = el("span", "hud-row-main");
    main.append(el("span", "hud-craft-name", row.title));
    if (row.sub) main.append(el("span", "hud-row-sub", row.sub));
    div.append(iconNode(row.item, row.knowing), main);
    if (row.count > 1) div.append(el("span", "hud-bag-count", `\u00d7${row.count}`));
    if (row.useLabel) {
      const button = el("button", "hud-row-btn", row.useLabel);
      button.type = "button";
      button.addEventListener("click", () =>
        onCommand({ kind: "use", actor: heroId, item: row.item }));
      div.append(button);
    }
    if ("equip" in row && row.equip) {
      const equip = el("button", "hud-row-btn", "Equip");
      equip.type = "button";
      equip.addEventListener("click", () =>
        onCommand({ kind: "equip", actor: heroId, item: row.item }));
      div.append(equip);
    }
    if (bag.slots && row.group !== "tools" && row.group !== "worn") {
      const drop = el("button", "hud-row-btn", "Drop");
      drop.type = "button";
      drop.addEventListener("click", () =>
        onCommand({ kind: "drop", actor: heroId, item: row.item }));
      div.append(drop);
    }
    list.append(div);
  }
  const split = el("div", "hud-split");
  split.append(rail, list);
  body.replaceChildren(split);
}
