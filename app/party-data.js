// DOM-free party data helpers for app/party.js, split out so they can be
// unit-tested in node (the view module touches document at load).
import Character from "../engine/character/character.js";
import Survival from "../engine/index.js";

const STAT_SHORT = { int: "Int", intuition: "Intu", strength: "Str", endurance: "End", dex: "Dex", will: "Will" };
// A character spec (or Hud sheet data) as a display card for the view.
// Raw chars carry stats flat (c.int); Hud sheet data nests them (c.stats.int)
// — read both, or every sheet shows all 3s (#172).
export function cardFor(c) {
  const bg = Character.BACKGROUNDS[c?.bg] || Character.BACKGROUNDS.castaway;
  return {
    name: c?.name || "A stranger", age: c?.age ?? 30, bgName: bg.name, blurb: bg.info,
    stats: Object.keys(Character.STATS).map(k => [STAT_SHORT[k], c?.stats?.[k] ?? c?.[k] ?? 3]),
    traits: (c?.traits || []).map(k => Character.TRAITS[k]?.name || k)
  };
}

// Companions who can still be commanded: alive and still with the party.
// A rescued/deserted companion keeps their hp but is gone (#186) —
// actorAlive is the filter, not hp alone.
export const companionsOf = g => Survival.actorsOf(g).slice(1).filter(a => Survival.actorAlive(a));
