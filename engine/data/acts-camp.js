// Action tables (plan.md R4.1): Camp and care: fire, shelter, sleep, treat, stoke, spear.
// ticks, base, needs, info, skill, trains, worky, labour, at, tool: the tuning and menu text.
// The run/prep/bill logic lives in engine/run/acts-camp.js; engine/run/actions.js merges the two.
export const campMeta = ({ WOOD, TOOLS, FIRE_TICKS }) => ({
  fire: {
    ticks: 3, base: 0.8,  needs: WOOD.fire + " wood", info: "light a campfire (burns " + FIRE_TICKS + " ticks, keeps night predators away; wet wood and a poor hand may fail)",
    skill: "firemaking",
    trains: ["firemaking"],
    worky: true,
  },
  shelter: {
    ticks: 6, base: null, needs: WOOD.shelter + " wood", info: "build a shelter on this tile",
    skill: "building",
    trains: ["building"],
    worky: true, labour: true,
  },
  sleep: {
    ticks: 8, base: null, needs: "nothing (a shelter and fire make it safe)", info: "sleep 8 ticks",
    // Someone who knows to keep off the bare ground sleeps under cover: for a sleep after a journey the wood (or, with no forest near, the leaves) is gathered before setting out.
  },
  treat: {
    ticks: 2, base: null, needs: "medicine or herbs, and an injury or illness", info: "treat an injury or illness (medicine, ground from herbs in a mortar, treats both together; a herb treats the worse one); {\"act\":\"treat\",\"item\":\"dog\"} treats the dog instead",
    skill: "medicine",
    trains: ["medicine"],
    worky: true,
  },
  stoke: {
    ticks: 1, base: null, needs: "a fire next to you and " + WOOD.stoke + " wood", info: "add wood to a burning fire so it lasts longer (the engine already does this by itself when a fire next to you runs low)",
    at: "fire",
  },
  spear: {
    ticks: 2, base: null, needs: WOOD.spear + " wood", info: "carve a spear (better fishing and hunting; it wears out after " + TOOLS.spear.uses + " uses)",
    skill: "crafting",
    trains: ["crafting"],
    worky: true, labour: true,
  },
});
