// Put items on the ground beside an actor, adding to a pile already there.
// False when there is no open tile next to them.
import { isPerishable } from "../rules/items.ts";
import { passable, tileAt } from "../rules/terrain.ts";
import { makeEntity } from "./entity-state.ts";
import { allocateId, type ActorState, type SimState } from "./state.ts";

const OFFSETS: readonly [number, number][] = [[1, 0], [0, 1], [-1, 0], [0, -1], [1, 1], [-1, 1]];

export function dropBeside(
  state: SimState, actor: ActorState, item: string, count: number,
  batches: readonly { count: number; stockedStep: number }[] = [{ count, stockedStep: state.step }],
): boolean {
  const aged = isPerishable(item)
    ? batches.map((b) => ({ item, count: b.count, stockedStep: b.stockedStep, storedStep: state.step }))
    : [];
  for (const [dx, dy] of OFFSETS) {
    const x = Math.floor(actor.x) + dx;
    const y = Math.floor(actor.y) + dy;
    if (!passable(state.world, x, y)) continue;
    const pile = state.entities.find((e) =>
      e.kind === "item" && e.item === item && Math.floor(e.x) === x && Math.floor(e.y) === y);
    if (pile) {
      pile.count += count;
      pile.stored.push(...aged);
    } else {
      const entity = makeEntity(
        allocateId(state), "item", x + 0.5, y + 0.5, tileAt(state.world, x, y) ?? "");
      entity.item = item;
      entity.count = count;
      entity.stored = aged;
      state.entities.push(entity);
    }
    return true;
  }
  return false;
}
