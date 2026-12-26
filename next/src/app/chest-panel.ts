// The open chest (plan.md 18): tap a row to move one stack.
import { itemDef } from "../rules/items.ts";
import { CHEST_SLOTS, chestCounts, chestSlotsUsed, inReach } from "../sim/chest.ts";
import type { Command } from "../sim/commands.ts";
import { findEntity, type SimState } from "../sim/state.ts";

export interface ChestPanelHooks {
  state(): SimState;
  send(command: Command): void;
  notice(text: string): void;
}

export function createChestPanel(root: HTMLElement, hooks: ChestPanelHooks) {
  const panel = document.createElement("div");
  panel.className = "chest-panel";
  panel.hidden = true;
  root.append(panel);
  let open: number | null = null;
  let shown = "";

  const close = (): void => { open = null; shown = ""; panel.hidden = true; };
  const button = (label: string, press: () => void): HTMLButtonElement => {
    const b = document.createElement("button");
    b.type = "button";
    b.textContent = label;
    b.addEventListener("click", press);
    return b;
  };

  const update = (): void => {
    if (open === null) return;
    const state = hooks.state();
    const hero = state.actors[0];
    const chest = findEntity(state, open);
    if (!hero || !chest || state.parasite.adrift || !inReach(hero, chest)) return close();
    const stored = chestCounts(chest);
    const key = JSON.stringify([stored, hero.inv]);
    if (key === shown) return;
    shown = key;
    const column = (title: string, items: Record<string, number>, kind: "chestPut" | "chestTake") => {
      const box = document.createElement("div");
      const head = document.createElement("strong");
      head.textContent = title;
      box.append(head);
      for (const [item, count] of Object.entries(items)) {
        if (count <= 0 || !itemDef(item)) continue;
        box.append(button(`${itemDef(item)!.name} ×${count}`, () =>
          hooks.send({ kind, actor: hero.id, target: chest.id, item })));
      }
      return box;
    };
    panel.replaceChildren(
      column("Pack (tap to store)", hero.inv, "chestPut"),
      column(`Chest ${chestSlotsUsed(chest)}/${CHEST_SLOTS} (tap to take)`, stored, "chestTake"),
      button("Close", close));
  };

  return {
    // True when the tapped thing was a chest.
    tap(id: number): boolean {
      const state = hooks.state();
      const chest = findEntity(state, id);
      const hero = state.actors[0];
      if (chest?.kind !== "chest" || !hero) return false;
      if (!inReach(hero, chest)) hooks.notice("Walk up to the chest.");
      else {
        open = id;
        shown = "";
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
