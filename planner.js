// Planner: looks past the current step. Two data tables drive it, so a new item or need is one entry, not new control flow.
//  MATERIALS (with each action's `bill`): what the rest of a plan will consume, gathered before setting out (not discovered at the far end).
//  NEEDS: what interrupts work (hunger, thirst, cold, exhaustion) and the step that deals with it.
// Pure logic, no DOM. survival.js hands in the few engine queries it uses (`q`).
(function () {
  "use strict";
  // Items gathered ahead (items.js `ahead`): the act that yields each and the kind of place it needs.
  const Items = typeof module !== "undefined" && module.exports ? require("./items.js") : globalThis.Items;
  const MATERIALS = Object.fromEntries(Object.entries(Items).filter(([, it]) => it.ahead).map(([k, it]) => [k, { act: it.from, kind: it.ahead }]));
  // Materials to collect before carrying out `todo`: [{ item, total, redundant: [steps the trip makes unnecessary] }].
  // Only worth doing ahead when the step that needs it is reached after travelling, or several steps draw on it.
  function shortfalls(s, todo, q) {
    const out = [];
    for (const item of Object.keys(MATERIALS)) {
      let total = 0, away = false, users = 0, far = false;
      const redundant = [];
      for (const st of todo) {
        if (st.act === MATERIALS[item].act && (!away || st.want)) break; // the plan already gathers it from here
        if (st.act === MATERIALS[item].act) { redundant.push(st); continue; }
        if (st.act === "goto" || q.travels(s, st.act)) away = true;
        const n = q.acts[st.act]?.bill?.(s, st, away, q)[item] || 0;
        if (n) { total += n; users++; far = far || away; }
      }
      if (total > s.inv[item] && (far || users > 1) && q.hasNear(s, MATERIALS[item].kind)) out.push({ item, total, redundant });
    }
    return out;
  }
  // How hard is it to deal with a need right now? "ready" (in the pack or right here), "raw" (needs cooking), "find" (has to be looked for
  // or walked to) or "hard" (looked for at night, or with night coming, in cold or in a storm). The harder, the sooner he acts (`below`).
  const harsh = (s, q) => q.isNight(s.time) || q.isNight(s.time + DUSK_AHEAD) || ["cold", "storm"].includes(q.weather(s));
  const DUSK_AHEAD = 4; // hours: food is sorted out before dark, not after
  const away = (s, q) => harsh(s, q) ? "hard" : "find";
  const stocked = s => Object.keys(Items).some(k => Items[k].eat && s.inv[k] > 0);
  // Checked before each attempt at a piece of work.
  //  supply  how hard the need is to meet now          below  the level he reacts at, for each answer
  //  step    how to deal with it                       enough stop dealing with it
  //  takes   the act whose full time must still fit    fail   said when the work stops because of this need
  //  busy    goals that already deal with it           feeds  true if an act brings in what is missing
  const NEEDS = [
    { key: "thirst", below: { ready: 35, find: 50, hard: 60 }, enough: 50, supply: (s, q) => q.within(s, "drink", 4) ? "ready" : away(s, q),
      busy: ["drink", "boil"], step: { act: "drink" }, say: "I'm getting thirsty, so I stop for a drink first.", fail: "I'm too thirsty to keep this up and there's no water I can get to." },
    { key: "hunger", below: { ready: 35, raw: 40, find: 50, hard: 65 }, enough: 50,
      supply: (s, q) => Object.keys(Items).some(k => Items[k].eat && !Items[k].eat.cooksTo && s.inv[k] > 0) ? "ready" : stocked(s) ? "raw" : away(s, q),
      busy: ["eat", "cook"], feeds: (s, act) => !stocked(s) && Object.values(Items).some(it => it.eat && it.from === act),
      step: { act: "eat" }, say: "I'm getting hungry, so I sort out some food first.", fail: "I'm too hungry to keep this up and I can't find anything to eat." },
    { key: "warmth", below: { ready: 25 }, enough: 26, step: { act: "fire" }, say: "I'm getting cold, so I warm up first.", skip: (s, q) => q.fireNear(s) },
    { key: "energy", below: { ready: 25, find: 30, hard: 40 }, enough: 40, supply: (s, q) => q.within(s, "shelter", 3) || q.within(s, "bed", 3) ? "ready" : away(s, q),
      takes: "sleep", step: { act: "sleep" }, say: "I'm worn out, so I rest before going on.", fail: "I'm too worn out to keep this up. I need to sleep." }
  ];
  // Work that can't wait is only interrupted at the normal limit: what gets him food or water, a fire or shelter against the cold, and the
  // wood for them.
  function essential(s, act, goal, q) {
    if (["eat", "cook", "drink", "boil"].includes(goal)) return true;
    if (goal === "shelter" && harsh(s, q)) return true;
    if (goal === "fire" && (harsh(s, q) || s.warmth < 50)) return true;
    return act === "chop" && harsh(s, q) && !q.fireNear(s) && s.inv.wood < q.WOOD.fire + q.WOOD.shelter;
  }
  // Acts marked `labour` are hard enough that a need comes first. Eating, drinking, sleeping and the like are never interrupted.
  // Returns [{ need, below, early }]: early = he is dropping work sooner than usual because help is far off.
  function pressing(s, act, goal, q) {
    if (!q.acts[act]?.labour) return [];
    const out = [];
    for (const need of NEEDS) {
      if (need.busy?.includes(goal) || need.feeds?.(s, act) || need.skip?.(s, q)) continue;
      const level = essential(s, act, goal, q) ? "ready" : need.supply?.(s, q) || "ready", below = need.below[level];
      if (s[need.key] < below) out.push({ need, below, early: level === "hard" });
    }
    return out;
  }

  const api = { MATERIALS, NEEDS, shortfalls, pressing };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else globalThis.Planner = api;
})();
