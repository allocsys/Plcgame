// Action tables (plan.md R4.1): Garden, escape and the dog: plant, harvest, salt, cure, light, raft, launch, feed, call, stay, wait.
// ticks, base, needs, info, skill, trains, worky, labour, at, tool: the tuning and menu text.
// The run/prep/bill logic lives in engine/run/acts-escape.js; engine/run/actions.js merges the two.
export const escapeMeta = (D) => ({
  plant: {
    ticks: 2, base: null, needs: "an empty garden plot and " + "2 berries", info: "plant berries in the garden plot; ripe in about three days (rain and summer hurry growth, cold, storm and winter slow it), then harvest",
    skill: "foraging", trains: ["foraging"], worky: true, at: "garden",
  },
  harvest: {
    ticks: 2, base: null, needs: "a ripe garden plot", info: "harvest the ripe berries from the garden plot (about 5 portions, more in summer, fewer in winter; left too long past ripe, the crop rots)",
    skill: "foraging", trains: ["foraging"], worky: true, at: "garden",
  },
  salt: {
    ticks: 3, base: null, needs: "the shore, a clay pot and a fire", info: "boil seawater in a clay pot over a fire at the shore: 2 salt, which cures raw food so it keeps for weeks",
    skill: "cooking", trains: ["cooking"], worky: true, labour: true, at: "shore",
  },
  cure: {
    ticks: 2, base: null, needs: "salt and raw food (1 salt cures 3 portions)", info: "salt all your raw food: salted food keeps about twenty days, far longer than dried, and needs no rack or fire",
    skill: "cooking", trains: ["cooking"], worky: true,
  },
  light: {
    ticks: 1, base: 0.8, needs: "a torch in the pack", info: "light a torch and carry the flame: it lights the dark, keeps night predators mostly off and makes the cave safe, for about 10 ticks; rain and sleep put it out",
    skill: "firemaking", trains: ["firemaking"], worky: true, labour: true,
  },
  raft: {
    ticks: 8, base: null, needs: "3 raft parts on the shore (or 1 part and 1 rope at a damaged raft to mend it)", info: "assemble a raft on the shore from 3 raft parts made at a workbench (room for two), then launch to sail for rescue; at a damaged raft, mend it with 1 part and 1 rope",
    skill: "building", trains: ["building"], worky: true, labour: true, at: "shore",
  },
  enlarge: {
    ticks: 8, base: null, needs: "a sound raft here, 2 raft parts and 1 rope", info: "enlarge the raft at the shore with 2 more raft parts and 1 rope, so she has room for three, the whole party",
    skill: "building", trains: ["building"], worky: true, labour: true, at: "raft",
  },
  launch: {
    ticks: 6, base: null, needs: "a raft here", info: "launch the raft and sail for rescue: the odds ride on the weather, the hull, the load and the food and clean water aboard; failure usually washes the boarded back hurt, and foul weather can lose them at sea. With a party, who boards is a choice (boarded: actor ids, supplies: 0, 2 or 4 of each kind) and companions may refuse a foul sea. Never done unasked",
    skill: "building", trains: ["building"], worky: true, labour: true, at: "raft",
  },
  feed: {
    ticks: 1, base: null, needs: "a dog nearby and food in the pack", info: "feed the dog one portion (scraps first: meat, fish, crab, eggs, then cooked, dried, salted, berries; optional item names the food). Feeding wins a wild dog's trust over days; a tamed dog must be kept fed or he leaves",
    at: "dog",
  },
  call: {
    ticks: 1, base: null, needs: "a tamed dog", info: "call the dog: he comes to you and follows again",
  },
  stay: {
    ticks: 1, base: null, needs: "a tamed dog beside you", info: "tell the dog to stay: he waits where he is (scavenging around camp) until called",
    at: "dog",
  },
  wait: {
    ticks: 1, base: null, needs: "nothing", info: "pass a tick",
  },
});
