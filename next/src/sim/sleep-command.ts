import { interruptAction } from "./actions.ts";
import { coverFor } from "./camp.ts";
import type { SimEvent } from "./events.ts";
import { clearMovement } from "./movement.ts";
import type { ActorState, SimState } from "./state.ts";

export function applySleep(state: SimState, actor: ActorState, events: SimEvent[]): void {
  // Sleep where they stand until rested, danger, a critical need
  // or a new order (plan.md 12.16). Ordering sleep while collapsed
  // turns the collapse into chosen sleep.
  actor.task = null;
  interruptAction(actor, "newOrder", events);
  clearMovement(actor);
  actor.order = { kind: "sleep" };
  actor.collapseStepsLeft = 0;
  if (!actor.asleep) {
    actor.asleep = true;
    events.push({ type: "fellAsleep", actor: actor.id });
    const cover = coverFor(state, actor);
    events.push({ type: "note", actor: actor.id, text: cover.cave
      ? "You sleep in the cave, out of the weather."
      : cover.hut ? "You sleep in your hut, warm and dry."
      : cover.sheltered ? (cover.bed
        ? "You sleep on your bed under the shelter."
        : "You sleep under your shelter.")
      : cover.bed ? "You sleep on your bed of leaves."
      : cover.full
        ? `The ${cover.shelter?.hut ? "hut" : "shelter"} is full, so you sleep rough beside it — expand the tent and everyone fits.`
        : "You sleep rough." });
  }
  events.push({ type: "orderSet", actor: actor.id, orderKind: "sleep" });
}
