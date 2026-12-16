// Planner due checks, stores and sky (plan.md R4.3): hanging food, carried water, tools,
// tomorrow's weather, traps and comfort. Each returns a step to do first, or null.
import Items from "../items/items.js";
import Mood from "../character/mood.js";
import { temper, waterCap, carriedWater } from "./needs.js";

// A surplus of raw food near a rack. Three or more raw portions, a rack a short walk away and no pressing hunger: he hangs the lot
// to dry before it turns, rather than carrying it until it rots. Once a command (survival.js keeps the flag).
export const HANG_RANGE = 6;
const HANG_SKIP = ["dry", "collect", "rack", "eat", "cook", "sleep", "goto", "fill", "drink", "boil", "cure", "salt"], HANG_AT = 3;
export function hangDue(s, act, goal, q) {
  if (!q.acts[act]?.labour || HANG_SKIP.includes(goal) || s.hunger < 40) return null;
  const raw = Object.keys(Items).filter(k => Items[k].eat?.cooksTo).reduce((n, k) => n + (s.inv[k] || 0), 0);
  if (raw < HANG_AT) return null;
  // Salt in hand cures the surplus where he stands, and salted keeps far longer than dried: that comes first.
  if (s.inv.salt >= Math.ceil(raw / 3)) return { say: temper(s) + "I have more raw food than I need and salt to cure it, so I salt it before it turns.", steps: [{ act: "cure" }] };
  if (!q.within(s, "rack", HANG_RANGE)) return null;
  return { say: temper(s) + "I have more raw food than I need, so I hang it on the rack to dry.", steps: [{ act: "dry" }] };
}

// Carried water, kept topped up. Before a trip longer than TRIP steps he fills up while a source is still near (within
// FILL_RANGE); passing a source before hard work, he refills in passing. Once a command either way (survival.js keeps the flag),
// and only with room in the containers, so a full flask never detours and an empty-handed man never tries.
const TRIP = 8, FILL_RANGE = 12, PASSING = 2, FILL_SKIP = ["fill", "drink", "boil", "goto", "sleep", "wait"];
const room = s => waterCap(s) > carriedWater(s);
export function fillDue(s, st, q) {
  if (!st || ["fill", "drink", "boil", "sleep", "wait"].includes(st.act) || st.to === "water" || !room(s)) return null;
  if ((q.trip?.(s, st) || 0) <= TRIP) return null;
  if (!q.atWater?.(s) && !q.within(s, "drink", FILL_RANGE)) return null;
  return { say: temper(s) + "It is a long way, so I fill my containers before setting out.", steps: [{ act: "fill" }] };
}
export function refillDue(s, act, goal, q) {
  if (!q.acts[act]?.labour || FILL_SKIP.includes(goal) || !room(s)) return null;
  if (!q.atWater?.(s) && !q.within(s, "drink", PASSING)) return null;
  return { say: temper(s) + "Water is right here, so I top up my containers.", steps: [{ act: "fill" }] };
}

// Tools kept in repair. Before a job that uses a known tool which is broken or nearly worn out, he gathers what it needs
// and remakes or mends it first (the step's own prep does the gathering). Not when the job in hand is the making itself,
// and not for a tool he has never had: that is ordered, or learned for the spear (wantsSpear in survival.js).
const TOOL_SKIP = ["make", "repair", "spear", "gather", "bench"]; // building the bench itself never waits on a hammer mended at it
export function toolDue(s, act, goal, q) {
  if (!q.acts[act]?.labour || TOOL_SKIP.includes(goal) || TOOL_SKIP.includes(act)) return null;
  const work = q.toolWork?.(s, act) || [];
  if (!work.length) return null;
  const names = work.map(({ name, step }) => step.act === "repair" ? "mend my " + name : "make a new " + name);
  return { say: temper(s) + "Before that, I " + names.join(" and ") + ".", steps: work.map(w => w.step) };
}

// Tomorrow's sky, as he reads it (q.forecast is his guess, right only as often as his intuition allows). Before hard work, from
// mid-morning on: fill containers before a heatwave, gather wood before a cold snap or a storm, and get a roof up before a
// thunderstorm if he has none near. Once a command (survival.js keeps the flag); each prep stops once it is done, so no loop.
const SKY_SKIP = ["fill", "drink", "boil", "chop", "shelter", "sleep", "eat", "cook", "treat", "wait", "goto", "fire"];
export function weatherDue(s, act, goal, q) {
  if (!q.acts[act]?.labour || SKY_SKIP.includes(goal) || s.time % 24 < 8 || !q.forecast) return null;
  const tomorrow = q.forecast(s);
  if (tomorrow === "heat" && room(s) && (q.atWater?.(s) || q.within(s, "drink", FILL_RANGE)))
    return { say: temper(s) + "The sky says heat tomorrow, so I fill my containers first.", steps: [{ act: "fill" }] };
  if (tomorrow === "thunder" && !q.sheltered(s) && !q.home?.(s) && (s.inv.wood >= q.WOOD.shelter || q.hasNear(s, "forest")))
    return { say: temper(s) + "Thunder is coming tomorrow, so I get a roof up first.", steps: [{ act: "shelter" }] };
  if (["cold", "storm", "thunder"].includes(tomorrow) && s.inv.wood < q.WOOD.shelter + q.WOOD.fire && q.hasNear(s, "forest"))
    return { say: temper(s) + "Bad weather tomorrow, so I gather wood while I can.", steps: [{ act: "chop", want: { item: "wood", n: q.WOOD.shelter + q.WOOD.fire, total: true } }] };
  return null;
}

// A trap left set while he goes hungry. A trap a short walk away (TRAP_RANGE) that has sat long enough to be worth checking
// (TRAP_DUE ticks; the catch chance stops growing at a day) is checked before food is looked for some other way, when he is
// hungry and has nothing ready to eat. Once a command (survival.js keeps the flag).
const TRAP_SKIP = ["check", "set", "eat", "cook", "sleep", "goto", "drink", "boil", "fill"], TRAP_RANGE = 6, TRAP_DUE = 12, TRAP_HUNGRY = 50;
export function trapDue(s, act, goal, q) {
  if (!q.acts[act]?.labour || TRAP_SKIP.includes(goal) || s.hunger >= TRAP_HUNGRY) return null;
  if (Object.keys(Items).some(k => Items[k].eat && !Items[k].eat.cooksTo && s.inv[k] > 0)) return null; // ready food in the pack comes first
  if (q.dueTrapWithin ? !q.dueTrapWithin(s, TRAP_RANGE, TRAP_DUE) : !(s.traps || []).some(t => s.time - t.set >= TRAP_DUE) || !q.within(s, "trap", TRAP_RANGE)) return null;
  return { say: temper(s) + "I'm hungry, and a trap has been set a while, so I check it first.", steps: [{ act: "check" }] };
}

// Low mood, every need met: a comfort before hard work, once a command (survival.js keeps the flag), so
// it can never loop or eat the day. A cooked meal first (variety well-feds him, mood.js), else a rest by
// a fire already burning, else a fire lit for the purpose when the wood is in hand. Pressing needs,
// urgent goals and a mood already comforted all skip it; the signal fire is left to the player (10 wood
// is too dear to spend unasked).
const COMFORT_SKIP = ["eat", "cook", "fire", "stoke", "wait", "sleep", "signal", "treat", "drink", "boil", "fill", "goto", "shelter", "bed", "raft", "enlarge", "launch", "flash", "respects"];
export function comfortDue(s, act, goal, q) {
  if (!q.acts[act]?.labour || COMFORT_SKIP.includes(goal) || Mood.moodOf(s) >= 40) return null;
  if (["hunger", "thirst", "warmth", "energy"].some(k => s[k] < 35)) return null; // a pressing need comes first
  const raw = Object.keys(Items).filter(k => Items[k].eat?.cooksTo).reduce((n, k) => n + (s.inv[k] || 0), 0);
  const ready = Object.keys(Items).filter(k => Items[k].eat && !Items[k].eat.cooksTo && s.inv[k] > 0);
  if (!Mood.has(s, "wellFed") && s.hunger < 85 && raw > 0 && (q.fireNear?.(s) || s.inv.wood >= q.WOOD.fire))
    return { say: temper(s) + "My spirits are low, so I cook a proper meal first.", steps: [{ act: "cook" }, { act: "eat" }] };
  if (!Mood.has(s, "wellFed") && s.hunger < 85 && ready.length >= 2)
    return { say: temper(s) + "My spirits are low, so I eat properly first.", steps: [{ act: "eat" }] };
  if (!Mood.has(s, "warmed") && q.fireNear?.(s))
    return { say: temper(s) + "My spirits are low, so I rest by the fire a while first.", steps: [{ act: "wait" }] };
  if (!Mood.has(s, "warmed") && s.inv.wood >= q.WOOD.fire && !["storm", "thunder"].includes(q.weather(s)))
    return { say: temper(s) + "My spirits are low, so I light a fire and rest by it first.", steps: [{ act: "fire" }, { act: "wait" }] };
  return null;
}

