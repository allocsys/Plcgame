// Action tables (plan.md R4.1): Eating and drinking: drink, boil, fill, eat, cook.
// ticks, base, needs, info, skill, trains, worky, labour, at, tool: the tuning and menu text.
// The run/prep/bill logic lives in engine/run/acts-food.js; engine/run/actions.js merges the two.
export const foodMeta = (D) => ({
  drink: {
    ticks: 1, base: null, needs: "carried water, water next to you, rain, or a swamp underfoot", info: "drink: carried clean water first, then a source, then carried dirty water (lake and swamp water can make you ill unless boiled; rainwater is cleaner); {\"act\":\"drink\",\"boil\":true} is the same as boil",
    at: "drink",
  },
  boil: {
    ticks: 2, base: null, needs: "carried dirty water and a fire, or water as for drink with a fire lit first", info: "boil the dirty water you carry at any fire (needs a pot or bamboo flask) and drink, or boil at a source: always safe",
    skill: "cooking",
    trains: ["cooking"],
    worky: true,
    at: "drink",
  },
  fill: {
    ticks: 1, base: null, needs: "a flask, pot or turtle shell with room, at the shore, the spring, in a swamp, or in rain", info: "fill your containers: spring water and rain count clean, lake and swamp water stays dirty until boiled",
    at: "drink",
  },
  eat: {
    ticks: 1, base: null, needs: "food in the pack", info: "eat the best food you carry",
  },
  cook: {
    ticks: 2, base: null, needs: "a fire next to you and raw food, or a named recipe (stew, soup, jam, trailmix, tea) and its ingredients", info: "cook all raw food; {\"act\":\"cook\",\"item\":\"stew\"} cooks a combined-ingredient recipe instead (stew: meat+berries; soup: fish or crab+herbs+water in a pot or flask; jam: 2 berries+salt; trailmix: dried+berries, no fire; tea: herbs+water in a pot or flask, a remedy)",
    skill: "cooking",
    trains: ["cooking"],
    worky: true,
  },
});
