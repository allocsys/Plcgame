// Action tables (plan.md R4.1): Craft: search, make, repair.
// ticks, base, needs, info, skill, trains, worky, labour, at, tool: the tuning and menu text.
// The run/prep/bill logic lives in engine/run/acts-craft.js; engine/run/actions.js merges the two.
export const craftMeta = ({ GARMENTS, TOOLS, Items }) => ({
  search: {
    ticks: 3, base: null, needs: "a place you have found: the wreck, the cave or the spring", info: "search a found place: {\"act\":\"search\",\"item\":\"wreck\"} loots the wreck once (wood, a container, a knife, a garment; broken timbers can hurt you, worse in a storm), searching the cave turns up loose stones but risks a fall in the dark without a fire, and the spring is clean water that never runs dry. Unnamed, the nearest found place",
    skill: "foraging",
    trains: ["foraging"],
    worky: true, labour: true,
    at: "site",
  },
  make: {
    ticks: 3, base: null, needs: "materials: " + [...Object.entries(GARMENTS).filter(([, g]) => g.make), ...Object.entries(Items).filter(([, it]) => it.make), ...Object.entries(TOOLS)].map(([k, g]) => k + " = " + Object.entries(g.make).map(([m, n]) => n + " " + m).join(", ") + (g.bench ? " (at a workbench)" : "") + (g.mortar ? " (needs a mortar)" : "")).join("; "),
    info: "sew a garment (leafcloak, feathercloak, hidecoat, hidecap; a sewing kit halves the cost) and put it on, make a water container (flask holds 2 drinks, pot holds 4; both can boil), worked goods (arrows, raft parts and a signal mirror at a workbench, medicine ground in a mortar, clay bricks, rope twisted from leaves, a torch), or make a tool (axe, knife and line by hand anywhere; hammer, saw, shovel, fishing rod, bow and mortar are bench work and need a workbench to stand at; tools wear out and can be repaired, or made again when broken): {\"act\":\"make\",\"item\":\"axe\"}",
    skill: "crafting",
    trains: ["crafting"],
    worky: true, labour: true,
  },
  repair: {
    ticks: 2, base: null, needs: "a worn tool or garment and about half its recipe (bench tools are mended at a workbench)", info: "mend a tool or garment back to full, for about half what making it costs (a broken tool cannot be mended; make it again; a sewing kit halves garment mending): {\"act\":\"repair\",\"item\":\"axe\"}",
    skill: "crafting",
    trains: ["crafting"],
    worky: true, labour: true,
  },
});
