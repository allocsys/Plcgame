// Planner materials (plan.md R4.3): what the rest of a plan will consume, gathered before
// setting out (with each action's `bill`), not discovered at the far end.
import Items from "../items/items.js";

// Items gathered ahead (items.js `ahead`): the act that yields each and the kind of place it needs.
export const MATERIALS = Object.fromEntries(Object.entries(Items).filter(([, it]) => it.ahead).map(([k, it]) => [k, { act: it.from, kind: it.ahead, risky: it.risky }]));
// Materials to collect before carrying out `todo`: [{ item, total, redundant: [steps the trip makes unnecessary] }].
// Only worth doing ahead when the step that needs it is reached after travelling, or several steps draw on it.
export function shortfalls(s, todo, q) {
  const out = [];
  for (const item of Object.keys(MATERIALS)) {
    if (MATERIALS[item].risky && !q.fit(s)) continue; // no hunting ahead for someone hurt or worn out; the step itself can still try
    let total = 0, away = false, users = 0, far = false;
    const tooled = new Set();
    const redundant = [];
    for (const st of todo) {
      if (st.act === MATERIALS[item].act && (!away || st.want)) break; // the plan already gathers it from here
      if (st.act === MATERIALS[item].act) { redundant.push(st); continue; }
      if (st.act === "goto" || q.travels(s, st.act, st)) away = true;
      let n = q.acts[st.act]?.bill?.(s, st, away, q)[item] || 0;
      if (item === "wood" && q.acts[st.act]?.tool === "spear" && !tooled.has("spear") && q.wantsSpear?.(s)) { n += q.WOOD.spear; tooled.add("spear"); } // one spear serves every hunt
      // A broken or nearly broken tool is remade or mended before its job, so its materials are gathered ahead too, once per tool.
      for (const { tool, cost } of q.toolWork?.(s, st.act) || []) if (!tooled.has(tool)) { tooled.add(tool); n += cost[item] || 0; }
      if (n) { total += n; users++; far = far || away; }
    }
    if (total > s.inv[item] && (far || users > 1) && q.hasNear(s, MATERIALS[item].kind)) out.push({ item, total, redundant });
  }
  return out;
}

