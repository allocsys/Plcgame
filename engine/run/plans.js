// Plans: validating what the AI returns (sanitizePlan), walking a route, and
// going to a named kind of place. Numbers the AI invents never reach the state.
import { isInt } from "../core/util.js";
import { GARMENTS, SLOTS } from "../items/clothing.js";
import { FOOD, RECIPES } from "../items/food.js";
import Items from "../items/items.js";
import { TOOLS } from "../items/tools.js";
import { TRAPS } from "../items/traps.js";
import { ACTS } from "./acts.js";
import { advance } from "./tick.js";
import { discover } from "../world/discovery.js";
import { TERRAIN, findPath, inside, tile } from "../world/gen.js";
import { KIND_TEXT, kindOf } from "../world/kinds.js";
import Sites from "../world/sites.js";
import { atKind, findNear } from "../world/targets.js";

// ---- Plans ----
// The AI returns { narration, route: [[x,y],...], steps: [{act, x?, y?}] }. Anything else is dropped. Numbers the AI invents
// (hp, chances, results) never reach the state: the engine rolls everything itself.
export const MAX_ROUTE = 6, MAX_STEPS = 6, MAX_TICKS = 48, STOP_HP = 0.3;

// "gather 6 wood" / "fish until I have 3": the act repeats until the pack holds enough (bounded by the time budget).
export const YIELDS = {};
for (const [k, it] of Object.entries(Items)) if (it.from) (YIELDS[it.from] ||= []).push(k);

export const MAX_WANT = 30, MAX_REPEAT = 20;

const wantOf = (act, w) => w && typeof w === "object" && (YIELDS[act] || []).includes(w.item) && isInt(w.n) && w.n >= 1 && w.n <= MAX_WANT ? { item: w.item, n: w.n, total: w.total === true } : null;

const pt = (w, p) => {
  const x = Array.isArray(p) ? p[0] : p?.x, y = Array.isArray(p) ? p[1] : p?.y;
  return inside(w, x, y) ? [x, y] : null;
};

// Hunt stance: fight or flee decides what happens when a boar charges (fight wins if both are given), sneak adds to the shot.
const huntStance = s => s && typeof s === "object" ? { ...(s.fight === true ? { fight: true } : s.flee === true ? { flee: true } : {}), ...(s.sneak === true ? { sneak: true } : {}) } : {};

export function sanitizePlan(raw, world) {
  const a = raw && typeof raw === "object" ? raw : {};
  const route = (Array.isArray(a.route) ? a.route : []).map(p => pt(world, p)).filter(Boolean).slice(0, MAX_ROUTE);
  const steps = [];
  for (const s of Array.isArray(a.steps) ? a.steps : []) {
    const act = String(typeof s === "string" ? s : s?.act || "").toLowerCase();
    if (!ACTS[act]) continue;
    if (act === "goto") {
      const kind = s && typeof s === "object" ? kindOf(s.to) : null, p = kind ? null : pt(world, s);
      if (kind) steps.push({ act, to: kind }); else if (p) steps.push({ act, x: p[0], y: p[1] });
    }
    else if (act === "eat" && s && typeof s === "object" && FOOD.includes(s.item)) steps.push({ act, item: s.item });
    else if (act === "cook" && s && typeof s === "object" && RECIPES[String(s.item || "").toLowerCase()]) steps.push({ act, item: String(s.item).toLowerCase() });
    else if (act === "feed") { const item = s && typeof s === "object" ? String(s.item || "").toLowerCase() : ""; steps.push(FOOD.includes(item) ? { act, item } : { act }); }
    else if (act === "treat" && s && typeof s === "object" && String(s.item || "").toLowerCase() === "dog") steps.push({ act, item: "dog" });
    else if (act === "make" || act === "wear") { const item = s && typeof s === "object" ? String(s.item || "").toLowerCase() : ""; if ((GARMENTS[item] && (act === "wear" || GARMENTS[item].make)) || (act === "make" && (Items[item]?.make || TOOLS[item]))) steps.push({ act, item }); }
    else if (act === "set") { const item = s && typeof s === "object" ? String(s.item || "").toLowerCase() : ""; steps.push(TRAPS[item] ? { act, item } : { act }); }
    else if (act === "search") { const item = s && typeof s === "object" ? String(s.item || s.to || "").toLowerCase() : ""; const kind = Sites.KINDS.includes(item) ? item : kindOf(item); steps.push(Sites.KINDS.includes(kind) ? { act, item: kind } : { act }); }
    else if (act === "repair") { const item = s && typeof s === "object" ? String(s.item || "").toLowerCase() : ""; steps.push(TOOLS[item] || GARMENTS[item] || SLOTS.includes(item) ? { act, item } : { act }); }
    else if (act === "strip") { const item = s && typeof s === "object" ? String(s.item || "").toLowerCase() : ""; steps.push(SLOTS.includes(item) || GARMENTS[item] ? { act, item } : { act }); }
    else if (act === "launch") {
      const boarded = s && typeof s === "object" && Array.isArray(s.boarded)
        ? [...new Set(s.boarded.filter(n => isInt(n) && n >= 0))].slice(0, 3) : null;
      const supplies = s && typeof s === "object" && [0, 2, 4].includes(s.supplies) ? s.supplies : null;
      steps.push({ act, ...(boarded?.length ? { boarded } : {}), ...(supplies != null ? { supplies } : {}) });
    }
    else if (act === "boil" || (act === "drink" && s && typeof s === "object" && s.boil === true)) steps.push({ act: "drink", boil: true }); // one meaning: boil, then drink
    else {
      const want = s && typeof s === "object" ? wantOf(act, s.want) : null;
      steps.push({ act, ...(want ? { want } : {}), ...(act === "hunt" ? huntStance(s) : {}) });
    }
    if (steps.length >= MAX_STEPS) break;
  }
  return { narration: typeof a.narration === "string" ? a.narration.trim().slice(0, 600) : "", route, steps };
}

// Walk to a tile one step at a time. Returns { ok, msg }. Stops early if you are badly hurt or the time budget runs out.
export function walkTo(s, world, x, y, ctx, events, rng, arrive) {
  const path = findPath(world, s.x, s.y, x, y);
  if (!path) { events.push({ act: "goto", ok: false, msg: "You cannot find a way there.", notes: [] }); return false; }
  const hp0 = s.hp;
  for (const [px, py] of path) {
    const cost = TERRAIN[tile(world, px, py)].cost;
    if (ctx.budget < cost) { events.push({ act: "goto", ok: false, msg: "You stop to get your bearings.", notes: [] }); return false; }
    s.x = px; s.y = py; ctx.budget -= cost; ctx.trail.push([px, py]);
    const seen0 = s.predators?.last, notes = advance(s, cost, "move", rng, world);
    if (notes.length) events.push({ act: "goto", ok: !s.over, msg: "", notes, ...(s.predators?.last !== seen0 ? { predator: true } : {}) }); // the painter shows its eyes for this step
    if (s.over) return false;
    discover(s, events, world);
    if (s.hp < hp0 && s.hp <= s.max * STOP_HP) { events.push({ act: "goto", ok: false, msg: "You stop, in no state to go on.", notes: [] }); return false; }
  }
  events.push({ act: "goto", ok: true, msg: arrive || "You arrive at " + TERRAIN[tile(world, x, y)].name + ".", notes: [] });
  return true;
}

// Walk to the nearest tile of a kind. quiet = an act is about to use the spot, so no "already there" line.
export function goKind(s, world, kind, ctx, events, rng, quiet) {
  if (atKind(s, world, kind, s.x, s.y)) { if (!quiet) events.push({ act: "goto", ok: true, msg: "You are already there.", notes: [] }); return true; }
  const t = findNear(world, s, kind);
  if (!t) { events.push({ act: "goto", ok: false, msg: Sites.KINDS.includes(kind) ? "You have not found " + Sites.SITES[kind].title + " yet." : kind === "site" ? "You have found nowhere worth searching yet." : "You find no " + (kind === "forage" ? "good ground" : kind === "fishing" ? "water" : kind) + " within reach.", notes: [] }); return false; }
  return walkTo(s, world, t[0], t[1], ctx, events, rng, KIND_TEXT[kind]);
}
