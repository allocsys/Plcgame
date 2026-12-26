// The open cooking pot: pick three ingredients, cook, take the dish.
import { itemDef } from "../rules/items.ts";
import { POT_INGREDIENTS, POT_SIZE, potDish } from "../rules/pot.ts";
import { stepsToSeconds } from "../rules/time-scale.ts";
import { inReach } from "../sim/chest.ts";
import { potReady, potReason } from "../sim/pot.ts";
import { findEntity } from "../sim/state.ts";
import type { ChestPanelHooks } from "./chest-panel.ts";

export function createPotPanel(root: HTMLElement, hooks: ChestPanelHooks) {
  const panel = document.createElement("div");
  panel.className = "chest-panel pot-panel";
  panel.hidden = true;
  root.append(panel);
  let open: number | null = null;
  let shown = "";
  let picked: string[] = [];

  const close = (): void => { open = null; panel.hidden = true; };
  const button = (label: string, press: () => void, off = false): HTMLButtonElement => {
    const b = document.createElement("button");
    b.type = "button";
    b.textContent = label;
    b.disabled = off;
    b.addEventListener("click", press);
    return b;
  };
  const name = (item: string): string => itemDef(item)?.name ?? item;

  const update = (): void => {
    if (open === null) return;
    const state = hooks.state();
    const hero = state.actors[0];
    const pot = findEntity(state, open);
    if (!hero || !pot || state.parasite.adrift || !inReach(hero, pot)) return close();
    const held = pot.stored[0];
    const wait = held ? Math.max(0, Math.ceil(stepsToSeconds(held.stockedStep - state.step))) : 0;
    const reason = held || picked.length < POT_SIZE ? null : potReason(state, hero, pot, picked);
    const key = JSON.stringify([picked, held, wait, hero.inv, reason]);
    if (key === shown) return;
    shown = key;
    const rows: HTMLElement[] = [];
    const line = document.createElement("strong");
    rows.push(line);
    if (held) {
      line.textContent = potReady(state, pot) ? `${name(held.item)} is ready.` : `${name(held.item)}: ${wait}s`;
      rows.push(button(`Take ${name(held.item)}`, () =>
        hooks.send({ kind: "potTake", actor: hero.id, target: pot.id }), !potReady(state, pot)));
    } else {
      const dish = potDish(picked);
      line.textContent = reason ?? (dish ? `Makes ${name(dish.item)}` : `Add ${POT_SIZE - picked.length} ingredients`);
      // Tap a picked one to take it back out.
      picked.forEach((item, n) => rows.push(button(`In pot: ${name(item)}`, () => { picked.splice(n, 1); update(); })));
      for (const item of POT_INGREDIENTS) {
        const left = (hero.inv[item] ?? 0) - picked.filter((p) => p === item).length;
        if (left > 0) rows.push(button(`${name(item)} ×${left}`, () => { picked.push(item); update(); }, picked.length >= POT_SIZE));
      }
      rows.push(button("Cook", () => {
        hooks.send({ kind: "potCook", actor: hero.id, target: pot.id, items: [...picked] });
        picked = [];
      }, picked.length < POT_SIZE || reason !== null));
    }
    rows.push(button("Close", close));
    panel.replaceChildren(...rows);
  };

  return {
    // True when the tapped thing was a pot.
    tap(id: number): boolean {
      const state = hooks.state();
      const pot = findEntity(state, id);
      const hero = state.actors[0];
      if (pot?.kind !== "cookpot" || !hero) return false;
      if (!inReach(hero, pot)) hooks.notice("Walk up to the pot.");
      else {
        open = id;
        shown = "";
        picked = [];
        panel.hidden = false;
        update();
      }
      return true;
    },
    update,
    // True when it was open.
    dismiss(): boolean {
      const was = open !== null;
      close();
      return was;
    },
  };
}
