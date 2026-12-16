// Action tables (plan.md R4.1): Rescue: signal, respects, flash.
// ticks, base, needs, info, skill, trains, worky, labour, at, tool: the tuning and menu text.
// The run/prep/bill logic lives in engine/run/acts-rescue.js; engine/run/actions.js merges the two.
export const rescueMeta = ({ WOOD }) => ({
  signal: {
    ticks: 4, base: null, needs: "rocks, " + WOOD.signal + " wood, a new day each time", info: "light a signal fire for rescue: only counts on a day a ship passes, and cannot be lit in rain, storm or thunderstorm (a signal mirror flashed in clear daylight is the other way to be seen)",
    skill: "firemaking",
    trains: ["firemaking"],
    worky: true, labour: true,
  },
  respects: {
    ticks: 2, base: null, needs: "a found predecessor's grave (goto remains), once a day at each grave", info: "pay respects at a predecessor's grave: remembered and inspired for two days, and a small lesson in the skill they were best at. Once a day at each grave",
    at: "remains",
  },
  flash: {
    ticks: 2, base: null, needs: "a signal mirror, high ground (rocks or a lookout), clear daytime, once a day", info: "flash a signal mirror at a passing ship: only counts on a ship day in clear daylight, with its own odds (a lookout helps); a seen flash counts like a seen signal fire. Never done unasked",
    skill: "crafting", trains: ["crafting"], at: "rocks",
  },
});
