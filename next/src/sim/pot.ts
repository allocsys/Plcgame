// Using a placed cooking pot: fill it at a lit fire, wait, take the dish.
// The pot's `stored` holds the dish; its stockedStep is when it is ready.
import { potDish } from "../rules/pot.ts";
import { secondsToSteps } from "../rules/time-scale.ts";
import { POT_SECONDS } from "../rules/pot.ts";
import { inReach } from "./chest.ts";
import { nearLitFire } from "./context.ts";
import type { SimEvent } from "./events.ts";
import { addItem, countOf, packRoom, removeItem } from "./inventory.ts";
import { findEntity, type ActorState, type EntityState, type SimState } from "./state.ts";

export const potReady = (state: SimState, pot: EntityState): boolean =>
  !!pot.stored[0] && state.step >= pot.stored[0].stockedStep;

// Why these three cannot go in, or null.
export function potReason(
  state: SimState, actor: ActorState, pot: EntityState, items: readonly string[],
): string | null {
  if (pot.stored.length) return "the pot is in use";
  if (!nearLitFire(state, pot.x, pot.y)) return "the pot needs a lit fire beside it";
  const dish = potDish(items);
  if (!dish) return "that will not make a meal";
  if (items.some((i) => countOf(actor, i) < items.filter((o) => o === i).length)) return "you do not have all of that";
  if (actor.water.clean + actor.water.dirty < dish.water) return "you need water for that";
  return null;
}

export function applyPot(
  state: SimState, actor: ActorState,
  command: { kind: "potCook" | "potTake"; target: number; items?: readonly string[] }, events: SimEvent[],
): string | null {
  const pot = findEntity(state, command.target);
  if (pot?.kind !== "cookpot") return "there is no pot there";
  if (!inReach(actor, pot)) return "walk up to the pot";
  if (command.kind === "potTake") {
    const held = pot.stored[0];
    if (!held) return "the pot is empty";
    if (!potReady(state, pot)) return "it is still cooking";
    const got = addItem(state, actor, held.item, Math.min(held.count, packRoom(state, actor, held.item)), events, false);
    if (!got) return "your pack is full";
    held.count -= got;
    pot.stored = pot.stored.filter((s) => s.count > 0);
    return null;
  }
  const items = Array.isArray(command.items) ? command.items : [];
  const reason = potReason(state, actor, pot, items);
  if (reason) return reason;
  const dish = potDish(items)!;
  for (const item of items) removeItem(actor, item, 1, events);
  // Carried dirty water boils safe in the pot, spent first.
  if (dish.water) {
    if (actor.water.dirty > 0) {
      actor.water.dirty -= 1;
      if (!actor.water.dirty) actor.water.risk = 0;
    } else actor.water.clean -= 1;
  }
  pot.stored = [{ item: dish.item, count: dish.n, stockedStep: state.step + secondsToSteps(POT_SECONDS), storedStep: state.step }];
  return null;
}
