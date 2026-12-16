// A new game: the starting state every other system reads and mutates.
import { emptyDog } from "../actors/dog.js";
import { emptyPredators } from "../actors/predators.js";
import Ch from "../character/character.js";
import Cd from "../character/conditions.js";
import Dreams from "../character/dreams.js";
import Mood from "../character/mood.js";
import { HP_MAX } from "../core/needs.js";
import { isInt } from "../core/util.js";
import { GARMENTS } from "../items/clothing.js";
import { emptyBatches, emptyInv } from "../items/food.js";
import { emptyTools } from "../items/tools.js";
import Sites from "../world/sites.js";

const startWear = c => ({ body: Ch.BACKGROUNDS[c.bg]?.wear in GARMENTS ? Ch.BACKGROUNDS[c.bg].wear : "shirt", head: null });

export function newGame(world, char) {
  const [x, y] = world.start, c = Ch.clean(char), max = HP_MAX + Ch.mods(c).hp, worn = startWear(c);
  return {
    v: 1, x, y, time: 0, hp: max, max, char: c, xp: Ch.startXp(c), lessons: Ch.cleanLessons(), wseed: isInt(world.seed) ? world.seed : 1,
    hunger: 80, thirst: 80, warmth: 80, energy: 90, injury: 0, illness: 0, sick: Cd.emptySick(),
    inv: emptyInv(), batches: emptyBatches(), water: { clean: 0, dirty: 0, risk: 0 }, tools: emptyTools(), fires: [], shelters: [], beds: [], racks: [], drying: [], traps: [], huts: [], stores: [], firepits: [], lookouts: [], gardens: [], benches: [], sites: Sites.emptySites(), predators: emptyPredators(), signalDays: [], mirrorDay: 0, legacyGift: null, camps: [], used: {}, torchUntil: 0, raft: null, dog: emptyDog(world.seed),
    debt: Cd.emptyDebt(), mood: Mood.START, effects: [], meals: [], lastRest: null, milestones: [], omens: Dreams.emptyOmens(), wet: 0, worn, wear: { [worn.body]: GARMENTS[worn.body].life }, gear: [], stiff: 0, campTry: 0, dressTry: 0, healTry: 0,
    over: false, escaped: false, cause: null
  };
}
