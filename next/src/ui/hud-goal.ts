// The top-right corner: the ambition pill (plan.md 21) and, under it, the
// host's conditions, each shown only while it applies.
import { levelFor } from "../rules/levels.ts";
import { STEPS_PER_DAY } from "../rules/time-scale.ts";
import { GOAL_WOOD, goalWood } from "../sim/goal.ts";
import { colonyFirstDayView } from "../sim/colony-start.ts";
import type { SimState } from "../sim/state.ts";

export function goalText(state: SimState): string {
  const goal = state.goal;
  if (!goal || goal.result || state.parasite.adrift) return "";
  const days = Math.max(1, Math.ceil((goal.due - state.step) / STEPS_PER_DAY));
  return `\u{1FAB5} Firewood ${goalWood(state)}/${GOAL_WOOD} \u00b7 ${days} ${days === 1 ? "day" : "days"} left`;
}

export function statusChips(state: SimState): string[] {
  const host = state.actors[0];
  if (!host || host.dead || state.parasite.adrift) return [];
  const torch = host.torchUntilStep - state.step;
  return [
    ...(host.growth ? [`\u{2B50} Lv ${levelFor(host.growth.xp)}`] : []),
    ...(host.illness > 0 ? ["\u{1F912} Sick"] : []),
    ...(host.injury > 0 ? ["\u{1FA79} Hurt"] : []),
    ...(host.wet >= 60 ? ["\u{1F4A7} Soaked"] : []), // the level mood.ts minds
    ...(torch > 0 ? [`\u{1F525} Torch ${Math.ceil(torch / (STEPS_PER_DAY / 24))}h`] : []),
  ];
}

function box(className: string): HTMLElement {
  const node = document.createElement("div");
  node.className = className;
  return node;
}

export function createGoalPill(): { element: HTMLElement; update(state: SimState): void } {
  const element = box("hud-corner");
  const pill = box("hud-goal");
  const chips = box("hud-conditions");
  element.append(pill, chips);
  let last: string | null = null;
  return {
    element,
    update(state) {
      const text = colonyFirstDayView(state).line || goalText(state); // the first day's ask comes first
      const list = statusChips(state);
      const next = `${text}|${list.join("|")}`;
      if (next === last) return;
      last = next;
      pill.textContent = text;
      pill.hidden = text === "";
      chips.replaceChildren(...list.map((label) => {
        const chip = box("hud-condition");
        chip.textContent = label;
        return chip;
      }));
    },
  };
}
