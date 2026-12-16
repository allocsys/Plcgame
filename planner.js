// Planner: looks past the current step. Two data tables drive it, so a new item or need is one entry, not new control flow.
//  MATERIALS + BILLS: what the rest of a plan will consume, gathered before setting out (not discovered at the far end).
//  NEEDS: what interrupts work (hunger, thirst, cold, exhaustion) and the step that deals with it.
// Pure logic, no DOM. survival.js hands in the few engine queries it uses (`q`).
(function () {
  "use strict";
  // How to get each material: the act that yields it and the kind of place that act needs.
  const MATERIALS = { wood: { act: "chop", kind: "forest" }, leaves: { act: "forage", kind: "forage" } };
  // What a step will consume. away = he will be somewhere else by then, so what is around him now does not count.
  const BILLS = {
    fire: (s, st, away, q) => !away && q.fireNear(s) ? {} : { wood: q.WOOD.fire },
    cook: (s, st, away, q) => !away && q.hasNear(s, "fire") ? {} : { wood: q.WOOD.fire },
    drink: (s, st, away, q) => !st.boil || (!away && q.hasNear(s, "fire")) ? {} : { wood: q.WOOD.fire },
    shelter: (s, st, away, q) => !away && q.sheltered(s) ? {} : { wood: q.WOOD.shelter },
    spear: (s, st, away, q) => s.spear ? {} : { wood: q.WOOD.spear },
    signal: (s, st, away, q) => ({ wood: q.WOOD.signal }),
    bed: (s, st, away, q) => ({ leaves: q.BED.leaves }),
    make: (s, st, away, q) => q.GARMENTS[st.item]?.make || {}
  };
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
        const n = BILLS[st.act]?.(s, st, away, q)[item] || 0;
        if (n) { total += n; users++; far = far || away; }
      }
      if (total > s.inv[item] && (far || users > 1) && q.hasNear(s, MATERIALS[item].kind)) out.push({ item, total, redundant });
    }
    return out;
  }
  // Checked before each attempt at a piece of work. below = start caring; step = how to deal with it; enough = stop dealing with it.
  const NEEDS = [
    { key: "thirst", below: 35, enough: 50, busy: ["drink", "boil"], step: { act: "drink" }, say: "I'm getting thirsty, so I stop for a drink first." },
    { key: "hunger", below: 35, enough: 50, busy: ["eat", "cook"], step: { act: "eat" }, say: "I'm getting hungry, so I sort out some food first.", fail: "I'm too hungry to keep this up and I can't find anything to eat." },
    { key: "warmth", below: 25, enough: 26, step: { act: "fire" }, say: "I'm getting cold, so I warm up first.", skip: (s, q) => q.fireNear(s) },
    { key: "energy", below: 12, enough: 40, step: { act: "sleep" }, say: "I'm worn out, so I rest before going on." }
  ];
  // Acts hard enough that a need comes first. Eating, drinking, sleeping and the like are never interrupted.
  const LABOUR = ["chop", "forage", "fish", "hunt", "shelter", "spear", "signal", "bed", "make"];
  const pressing = (s, act, goal, q) => LABOUR.includes(act) ? NEEDS.filter(n => s[n.key] < n.below && !n.busy?.includes(goal) && !n.skip?.(s, q)) : [];

  const api = { MATERIALS, BILLS, NEEDS, LABOUR, shortfalls, pressing };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else globalThis.Planner = api;
})();
