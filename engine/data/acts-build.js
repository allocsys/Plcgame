// Action tables (plan.md R4.1): Clothing and buildings: wear, strip, hut, storage, stash, retrieve, firepit, hearth, lookout, climb, garden, bench.
// ticks, base, needs, info, skill, trains, worky, labour, at, tool: the tuning and menu text.
// The run/prep/bill logic lives in engine/run/acts-build.js; engine/run/actions.js merges the two.
export const buildMeta = (D) => ({
  wear: {
    ticks: 1, base: null, needs: "a garment you own", info: "put on a garment you carry: {\"act\":\"wear\",\"item\":\"jacket\"}",
  },
  strip: {
    ticks: 1, base: null, needs: "something worn", info: "take off a garment or a slot (body, head): {\"act\":\"strip\",\"item\":\"body\"}; clothes you take off stay in the pack",
  },
  stash: {
    ticks: 1, base: null, needs: "a storage pit and food in the pack", info: "put the food you carry into the storage pit (up to 12 portions; it ages at half rate there, batches and their ages kept)",
    worky: true, at: "storage",
  },
  retrieve: {
    ticks: 1, base: null, needs: "food in a storage pit", info: "take the food out of the storage pit, oldest first; the time it spent ageing slowly there is credited back to its age",
    worky: true, at: "storage",
  },
  hearth: {
    ticks: 6, base: null, needs: "a firepit under you and clay or bricks", info: "upgrade the firepit you stand on: clay hearth, then stone fireplace — longer fires, less wood, wind and rain kept out",
    skill: "building", trains: ["building"], worky: true, labour: true,
  },
  expand: {
    ticks: 5, base: null, needs: "a shelter or hut under you; wood and leaves, then a hide", info: "expand the shelter or hut you stand on with a lean-to wing so it sleeps two, then three (the whole party); without it, sleepers past its capacity sleep rough beside it",
    skill: "building", trains: ["building"], worky: true, labour: true,
  },
  insulate: {
    ticks: 5, base: null, needs: "a shelter or hut under you; leaves and a hide, then clay", info: "insulate the shelter or hut you stand on: leaf-and-hide lining, then clay-daubed double walls — less cold and wet chill gets in, and sleep is better",
    skill: "building", trains: ["building"], worky: true, labour: true,
  },
  climb: {
    ticks: 2, base: null, needs: "a lookout platform", info: "climb the lookout and look around: places within three tiles are spotted, animal sign nearby is read, and tomorrow's sky is judged from up high",
    skill: "foraging", trains: ["foraging"], worky: true, at: "lookout",
  },
});
