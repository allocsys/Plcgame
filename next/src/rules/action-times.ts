// Host action times (plan.md section 5): the host works at this
// pace, companions at theirs. Seconds at base skill; yields stay.
// (Was the direct-play table; colony balance is tuned to it.)
// An id not listed (hunt, launch) keeps its built time.
import type { ActionDef } from "./actions.ts";

export const HOST_SECONDS: Readonly<Record<string, number>> = {
  pickup: 0.2, stash: 0.2, retrieve: 0.2, collect: 0.2,
  drink: 1, eat: 1, fill: 1, wear: 1, stoke: 1, inspect: 1, feeddog: 1, dogstay: 1, dogfollow: 1,
  forage: 1.5, plant: 1.5, harvest: 1.5,
  light: 2, checktrap: 2,
  gather: 3, dig: 3, fire: 3, treat: 3, make: 3, repair: 3, climb: 3, dry: 3, cure: 3,
  chop: 4, settrap: 4, cook: 4,
  boil: 5, search: 5, salt: 5,
  fish: 8,
  rack: 10, firepit: 10, bed: 12, expand: 15, insulate: 15, garden: 15, bench: 15,
  shelter: 18, storage: 18, hearth: 18, hut: 24, lookout: 24, kiln: 24, raft: 24, enlarge: 24,
  mill: 28, wellhouse: 30, chest: 6, cookpot: 6, wall: 3, gate: 6, well: 30, forge: 30,
};

export function hostAction(action: ActionDef): ActionDef {
  const seconds = HOST_SECONDS[action.id];
  return seconds === undefined ? action : { ...action, seconds };
}
