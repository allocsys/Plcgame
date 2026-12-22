// Character creation sheet (moved out of hud-escape.ts, RESCUE-1).
// Models in ui/character-model.ts; this file only renders and hands
// the finished sheet to the callback.

import {
  AGE_MAX, AGE_MIN, BACKGROUND_INFO, STAT_INFO, TRAIT_INFO, defaultSheet,
} from "../rules/character.ts";
import type { CharacterSheet } from "../rules/character.ts";
import { BACKGROUNDS } from "../rules/companions.ts";
import { sheetModel } from "./character-model.ts";

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K, className: string, text?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

// Character creation sheet: name, age, background, stat
// allocation and traits against the point budget, live
// problem line. Start sends the sheet; Skip keeps defaults.
export function createCreationSheet(
  onDone: (sheet: CharacterSheet | null) => void,
): { element: HTMLElement; show(): void } {
  const root = el("div", "hud-create");
  root.hidden = true;
  const sheet = defaultSheet();
  let custom = false; // stats and traits stay folded until asked for
  function render(): void {
    const model = sheetModel(sheet);
    root.replaceChildren();
    const card = el("div", "hud-end-card hud-create-card");
    card.append(el("h2", "hud-end-title", "Whose head do you live in?"));
    const name = el("input", "hud-seed");
    name.placeholder = "Name";
    name.value = sheet.name;
    name.setAttribute("aria-label", "Character name");
    name.addEventListener("input", () => { sheet.name = name.value; });
    const age = el("input", "hud-seed");
    age.type = "number";
    age.min = String(AGE_MIN);
    age.max = String(AGE_MAX);
    age.value = String(sheet.age);
    age.setAttribute("aria-label", "Age");
    age.addEventListener("change", () => {
      sheet.age = Math.min(AGE_MAX, Math.max(AGE_MIN, Number(age.value) || sheet.age));
      render();
    });
    const bg = el("select", "hud-seed");
    for (const [key, info] of Object.entries(BACKGROUND_INFO)) {
      if (!(BACKGROUNDS[key]?.weight)) continue; // old island backgrounds stay loadable, not offered
      const opt = el("option", "", `${info.name} — ${info.info}`);
      opt.value = key;
      opt.selected = sheet.background === key;
      bg.append(opt);
    }
    bg.addEventListener("change", () => { sheet.background = bg.value; });
    card.append(name, age, bg);
    const more = el("details", "");
    more.open = custom;
    more.addEventListener("toggle", () => { custom = more.open; });
    more.append(el("summary", "hud-empty", "Change stats and traits"));
    more.append(el("p", "hud-empty",
      `Points left: ${model.pointsLeft} (a stat step up costs 2, down buys 2 back)`));
    for (const [key, info] of Object.entries(STAT_INFO)) {
      const k = key as keyof CharacterSheet["stats"];
      const row = el("div", "hud-row");
      row.append(el("span", "hud-row-main", `${info.name} ${sheet.stats[k]}`));
      const down = el("button", "hud-row-btn", "−");
      down.type = "button";
      down.disabled = sheet.stats[k] <= 1;
      down.addEventListener("click", () => { sheet.stats[k] -= 1; render(); });
      const up = el("button", "hud-row-btn", "+");
      up.type = "button";
      up.disabled = sheet.stats[k] >= 5;
      up.addEventListener("click", () => { sheet.stats[k] += 1; render(); });
      row.append(down, up);
      more.append(row);
    }
    for (const [key, info] of Object.entries(TRAIT_INFO)) {
      const row = el("div", "hud-row");
      const has = sheet.traits.includes(key);
      row.append(el("span", "hud-row-main",
        `${has ? "☑" : "☐"} ${info.name} — ${info.up}; ${info.down}`));
      const btn = el("button", "hud-row-btn", has ? "Drop" : "Take");
      btn.type = "button";
      btn.addEventListener("click", () => {
        sheet.traits = has
          ? sheet.traits.filter((t) => t !== key) : [...sheet.traits, key];
        render();
      });
      row.append(btn);
      more.append(row);
    }
    card.append(more);
    if (model.problem) card.append(el("p", "hud-empty", model.problem));
    const row = el("div", "hud-row");
    const start = el("button", "hud-row-btn", "Begin");
    start.type = "button";
    start.disabled = model.problem !== null;
    start.addEventListener("click", () => { root.hidden = true; onDone({ ...sheet }); });
    const skip = el("button", "hud-row-btn", "Skip");
    skip.type = "button";
    skip.addEventListener("click", () => { root.hidden = true; onDone(null); });
    row.append(start, skip);
    card.append(row);
    root.append(card);
  }
  return {
    element: root,
    show(): void { root.hidden = false; render(); },
  };
}
