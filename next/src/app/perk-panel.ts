// The level-up pick (plan.md 18): two perks, shown while one is owed.
import { PERK_INFO, levelFor, perkOffer } from "../rules/levels.ts";
import type { ChestPanelHooks } from "./chest-panel.ts";

export function createPerkPanel(root: HTMLElement, hooks: Pick<ChestPanelHooks, "state" | "send">) {
  const panel = document.createElement("div");
  panel.className = "chest-panel pot-panel";
  panel.hidden = true;
  root.append(panel);
  let shown = "";
  let later = -1; // perks held when "Later" was pressed

  const button = (label: string, press: () => void): HTMLButtonElement => {
    const b = document.createElement("button");
    b.type = "button";
    b.textContent = label;
    b.addEventListener("click", press);
    return b;
  };

  return {
    update(): void {
      const state = hooks.state();
      const hero = state.actors[0];
      const growth = hero?.growth;
      const offer = hero && !hero.dead && !state.parasite.adrift ? perkOffer(growth) : null;
      if (!hero || !growth || !offer || growth.perks.length === later) {
        panel.hidden = true;
        shown = "";
        return;
      }
      const key = `${hero.id}:${growth.perks.length}:${levelFor(growth.xp)}`;
      panel.hidden = false;
      if (key === shown) return;
      shown = key;
      const title = document.createElement("strong");
      title.textContent = `Level ${levelFor(growth.xp)}: pick a perk`;
      panel.replaceChildren(title,
        ...offer.map((perk) => button(`${PERK_INFO[perk].name}: ${PERK_INFO[perk].info}`, () =>
          hooks.send({ kind: "perk", actor: hero.id, perk }))),
        button("Later", () => { later = growth.perks.length; }));
    },
  };
}
