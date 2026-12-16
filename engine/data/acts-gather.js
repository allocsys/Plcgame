// Action tables (plan.md R4.1): Gathering: goto, forage, fish, hunt, chop, gather, dig.
// ticks, base, needs, info, skill, trains, worky, labour, at, tool: the tuning and menu text.
// The run/prep/bill logic lives in engine/run/acts-gather.js; engine/run/actions.js merges the two.
export const gatherMeta = ({ KINDS }) => ({
  goto: {
    ticks: 0, base: null, needs: "\"to\": " + KINDS.join("|") + " (nearest one, no coordinates needed), or x and y of a land tile", info: "walk to the nearest place of a kind, or to a tile"
  },
  forage: {
    ticks: 2, base: 0.6,  needs: "grass, forest, swamp, hills, or a shore with crabs", info: "gather berries (most in autumn, fewest in winter), sometimes herbs (most in swamps); in the forest, bamboo for a flask until you have one; where birds nest, eggs (most in spring) and feathers; where crabs scuttle, crabs",
    skill: "foraging",
    trains: ["foraging"],
    worky: true, labour: true,
    at: "forage",
  },
  fish: {
    ticks: 3, base: 0.5,  needs: "water next to you", info: "catch a fish (a fishing rod beats a line)",
    skill: "fishing",
    trains: ["fishing"],
    worky: true, labour: true,
    at: "fishing",
    tool: "spear", // carved first by someone who knows it helps (planner.js gathers its wood ahead)
  },
  hunt: {
    ticks: 4, base: 0.35, needs: "forest or an animal", info: "hunt; deer, boar, goats and turtles give more meat (boar charge, snakes may bite, turtles leave a shell, birds leave feathers; a bow with arrows hunts from a distance, so nothing charges or bites). Optional fields: sneak (+10% shot, and a snake is less likely to bite), fight or flee (what to do if a boar charges)",
    skill: "hunting",
    trains: ["hunting", "sneaking"],
    worky: true, labour: true,
    at: "game",
    tool: "spear", // carved first by someone who knows it helps (planner.js gathers its wood ahead)
  },
  chop: {
    ticks: 3, base: 0.9,  needs: "forest", info: "gather wood (a saw also saws planks, which pay the wood share of a building)",
    skill: "building",
    trains: ["building"],
    worky: true, labour: true,
    at: "forest",
  },
  gather: {
    ticks: 2, base: 0.85, needs: "rocks, hills or the cave", info: "gather stones (for a stone axe, a stone knife and a clay pot; the cave floor is littered with them)",
    skill: "foraging",
    trains: ["foraging"],
    worky: true, labour: true,
    at: "stones",
  },
  dig: {
    ticks: 2, base: 0.85, needs: "a swamp, or sand beside water", info: "dig clay (twice as fast and twice as much with a shovel; 2 clay make 2 bricks, which pay the stone share of a building)",
    skill: "foraging",
    trains: ["foraging"],
    worky: true, labour: true,
    at: "clay",
  },
});
