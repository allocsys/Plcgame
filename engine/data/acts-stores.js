// Action tables (plan.md R4.1): Stores and traps: bed, rack, dry, collect, set, check.
// ticks, base, needs, info, skill, trains, worky, labour, at, tool: the tuning and menu text.
// The run/prep/bill logic lives in engine/run/acts-stores.js; engine/run/actions.js merges the two.
export const storesMeta = ({ WOOD, BED }) => ({
  bed: {
    ticks: 4, base: null, needs: BED.leaves + " leaves, dry ground to build on", info: "make a bed of leaves on this tile; inside a shelter it is the best rest, on open ground it is better than bare earth and spares you the stiffness",
    skill: "building",
    trains: ["building"],
    worky: true, labour: true,
  },
  rack: {
    ticks: 4, base: null, needs: WOOD.rack + " wood, dry ground to build on", info: "build a drying rack on this tile (at most 3): raw food hung on it keeps far longer dried; sun on sand dries faster, a fire beside it smokes",
    skill: "building",
    trains: ["building"],
    worky: true, labour: true,
  },
  dry: {
    ticks: 2, base: null, needs: "a drying rack and raw food", info: "hang all your raw food on the nearest rack to dry (about a day of dry weather; rain pauses it, heat, a calm spell and sun on sand are faster, fog and cold slow it, a fire beside the rack smokes it in about 8 ticks)",
    skill: "cooking",
    trains: ["cooking"],
    worky: true,
    at: "rack",
    // Smoking keeps a fire going, so a plan that dries beside a burning fire gathers a log for it first.
  },
  collect: {
    ticks: 1, base: null, needs: "dried food ready on a rack", info: "take the dried food off the rack (dried food keeps for about ten days)",
    worky: true,
    at: "rack",
  },
  set: {
    ticks: 3, base: null, needs: "materials and a place: snare = 2 wood, 2 leaves in forest or grass; fishtrap = 3 wood, 3 leaves beside water (at most 4 traps, one to a tile)",
    info: "set a trap that catches food while you are away, checked later with check: {\"act\":\"set\",\"item\":\"snare\"} or {\"act\":\"set\",\"item\":\"fishtrap\"}; unnamed, whichever this place suits. The longer it sits (up to a day) the likelier a catch; left too long, the catch is robbed. A trap stands 6 checks, then breaks",
    skill: "crafting",
    trains: ["crafting", "hunting"],
    worky: true, labour: true,
  },
  check: {
    ticks: 2, base: null, needs: "a trap you have set", info: "check the nearest trap (or the one here): take any catch and reset it; a catch left too long may have been robbed, and a trap breaks after 6 checks",
    skill: "hunting",
    trains: ["hunting"],
    worky: true,
    at: "trap",
  },
});
