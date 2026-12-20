// He learns what each food source gives (FORAGE-3): while the berries
// are thin and he is thinking about food, every forage, fishing trip,
// hunt and garden harvest he finishes is remembered as worked (food in
// hand) or failed (a failed roll, nothing gained). A trap check counts
// the same (a catch is food in hand; empty or robbed is a miss), and it
// is learned even when he is no longer pondering, because a trap is
// checked hours after the thought that set it. The memory fades and
// weighs into sourceFit (rules/forage-memory.ts). Reads this step's
// events, so it runs every step. No RNG: same events, same memory.

import type { SourceId } from "../rules/food-sources.ts";
import { remember } from "../rules/forage-memory.ts";
import { itemDef } from "../rules/items.ts";
import type { SimEvent } from "./events.ts";
import type { SimState } from "./state.ts";
import { livingParty } from "./state.ts";

// The act that tries each source. Checking a trap is the act that tells
// whether the trap source worked (setting one tells nothing yet).
const SOURCE_OF: Record<string, SourceId> = {
  forage: "farther", fish: "fish", hunt: "hunt", harvest: "garden", checktrap: "trap",
};

export function updateForageLearn(state: SimState, events: SimEvent[]): void {
  if (state.parasite.adrift) return;
  for (const e of events) {
    if (e.type !== "actionCompleted" || !Object.hasOwn(SOURCE_OF, e.action)) continue;
    const id = SOURCE_OF[e.action];
    const actor = livingParty(state).find((a) => a.id === e.actor);
    if (!id || !actor) continue;
    if (!actor.mind.forage.pondering && e.action !== "checktrap") continue;
    const failed = events.some((f) =>
      f.type === "actionFailed" && f.actor === e.actor && f.action === e.action);
    // A hunt feeds through the kill itself; the rest must put food in hand.
    const fed = e.action === "hunt" || events.some((g) =>
      g.type === "itemGained" && g.actor === e.actor && Boolean(itemDef(g.item)?.eat));
    remember(actor.mind.forage.memory, id, !failed && fed, state.step);
  }
}
