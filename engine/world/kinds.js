// Kinds of place a plan may name, and exploration-site state (seen/looted).
// Site placement itself lives in sites.js; this is the vocabulary over it.
import Sites from "./sites.js";

// ---- Targets by kind ----
// The AI (or a tap) names a kind of place; the engine finds the nearest tile that fits, so nobody has to guess coordinates.
// water = a land tile with water next to it (where you can fish and drink); fire = next to a burning fire; forage = grass or forest.
export const KIND_TEXT = {
  water: "You make your way to the water's edge.", forest: "You head into the trees.", rocks: "You climb up to the rocks.",
  sand: "You head to the sand.", grass: "You head to open grass.", fire: "You go back to the fire.", shelter: "You return to your shelter.", remains: "You make your way to the old camp.", rack: "You go to the drying rack.",
  swamp: "You wade into the swamp.", hills: "You climb into the hills.",
  fishing: "You look for a place to fish.", forage: "You look for a place to forage.", game: "You follow the tracks.", drink: "You make your way to the water's edge.", bed: "You go back to your bed of leaves.", stones: "You look for loose stones.",
  crabs: "You make your way to where the crabs scuttle.", nest: "You look for a bird's nest.", turtle: "You follow the turtle's trail in the sand.",
  trap: "You go to check your trap.", snare: "You look for a good place for a snare.", fishtrap: "You look for a good place for a fish trap.",
  wreck: "You make your way to the wreck.", cave: "You make your way to the cave.", spring: "You make your way to the spring.", site: "You make your way there.",
  hut: "You return to your hut.", storage: "You go to the storage pit.", firepit: "You go to the stone firepit.", lookout: "You go to the lookout platform.", garden: "You go to the garden plot.", bench: "You go to your workbench.", clay: "You look for clay to dig.",
  upgradable: "You return to your shelter.", storageroom: "You go to the storage pit.", storagefull: "You go to the storage pit.", gardenempty: "You go to the garden plot.", gardenripe: "You go to the garden plot.", shore: "You make your way to the shore.", raft: "You go to your raft.", dog: "You go to the dog."
};

export const KINDS = ["water", "forest", "rocks", "sand", "grass", "swamp", "hills", "fire", "shelter", "remains", "rack", "trap", "wreck", "cave", "spring", "hut", "storage", "firepit", "lookout", "garden", "bench", "raft", "dog"]; // what a plan may ask for (forage, game, the trap spots and any site are internal)

const KIND_ALIAS = { lake: "water", shore: "water", river: "water", pond: "water", woods: "forest", trees: "forest", rock: "rocks", beach: "sand", camp: "shelter", ruins: "remains", grave: "remains", "old camp": "remains", campfire: "fire", marsh: "swamp", bog: "swamp", hill: "hills", "drying rack": "rack", traps: "trap", snare: "trap", fishtrap: "trap", "fish trap": "trap", shipwreck: "wreck", boat: "wreck", cavern: "cave", "storage pit": "storage", chest: "storage", storehouse: "storage", pit: "storage", "fire pit": "firepit", hearth: "firepit", platform: "lookout", tower: "lookout", plot: "garden", "garden plot": "garden", workbench: "bench", "work bench": "bench", "my raft": "raft", puppy: "dog", companion: "dog" };

export const kindOf = v => { const k = String(v || "").trim().toLowerCase(); return KINDS.includes(k) ? k : KIND_ALIAS[k] || null; };

// Sites (sites.js) are placed by the seed; the state only remembers seen and looted. A site he has
// not found yet is not a place he can be sent to, so the kinds below ask for seen first: nobody
// beelines to a wreck he has never laid eyes on. Standing on one is another matter (waterAt,
// sheltered): he is there, found or not.
export const siteState = (s, k) => s.sites?.[k] || {};

export const seenSite = (s, k) => siteState(s, k).seen === true;

export const atSite = (w, kind, x, y) => { const p = Sites.siteOf(w, kind); return !!p && p.x === x && p.y === y; };
