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
  // Checked before each attempt at a piece of work. below = start caring; step = how to deal with it; enough = stop dealing with it.
  // takes = the act whose full time must still fit in this command; fail = said when the work stops because the need is still under LOW.
  const NEEDS = [
    { key: "thirst", below: 35, enough: 50, busy: ["drink", "boil"], step: { act: "drink" }, say: "I'm getting thirsty, so I stop for a drink first." },
    { key: "hunger", below: 35, enough: 50, busy: ["eat", "cook"], step: { act: "eat" }, say: "I'm getting hungry, so I sort out some food first.", fail: "I'm too hungry to keep this up and I can't find anything to eat." },
    { key: "warmth", below: 25, enough: 26, step: { act: "fire" }, say: "I'm getting cold, so I warm up first.", skip: (s, q) => q.fireNear(s) },
    { key: "energy", below: 25, enough: 40, takes: "sleep", step: { act: "sleep" }, say: "I'm worn out, so I rest before going on.", fail: "I'm too worn out to keep this up. I need to sleep." }
  ];
  // Acts marked `labour` are hard enough that a need comes first. Eating, drinking, sleeping and the like are never interrupted.
  const pressing = (s, act, goal, q) => q.acts[act]?.labour ? NEEDS.filter(n => s[n.key] < n.below && !n.busy?.includes(goal) && !n.skip?.(s, q)) : [];

  const api = { MATERIALS, NEEDS, shortfalls, pressing };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else globalThis.Planner = api;
})();
