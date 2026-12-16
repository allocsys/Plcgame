// Validating a saved state (cleanState): every field checked or defaulted, so an
// old or damaged save loads as a safe state. Additive fields need no migration.
// A pre-Companion save has the hero's personal fields flat on the state and no
// actors[]; it loads as a one-actor party, identical play (SAVE_V 8).
import { PARTY_CAP, makeActor, promoteNext } from "../actors/actor.js";
import { cleanRel } from "../actors/bond.js";
import { cleanConduct, cleanRation } from "../actors/conduct.js";
import { cleanNewcomer } from "../actors/gen.js";
import { cleanDog } from "../actors/dog.js";
import { cleanPredators } from "../actors/predators.js";
import { cleanPartyLog } from "../actors/party-log.js";
import { cleanEnding, cleanRescue } from "../actors/rescue.js";
import { cleanCrisis } from "../actors/extremes.js";
import Ch from "../character/character.js";
import Cd from "../character/conditions.js";
import Dreams from "../character/dreams.js";
import { level } from "../character/health.js";
import Mood from "../character/mood.js";
import { milestoneFacts } from "../character/omens.js";
import { dayNum } from "../core/clock.js";
import { MAX_NEED } from "../core/needs.js";
import { clamp, isInt } from "../core/util.js";
import { BUILDINGS, GROW_TICKS, STORE_CAP, cleanTentUp } from "../items/buildings.js";
import { GARMENTS, HUT_REST, SLOTS, cleanWear } from "../items/clothing.js";
import { TORCH_TICKS } from "../items/fire.js";
import { DRY_TICKS, FOOD, MAX_BATCHES, MAX_RACKS, PERISH, RAW, emptyBatches } from "../items/food.js";
import { cleanTools } from "../items/tools.js";
import { MAX_TRAPS, TRAPS } from "../items/traps.js";
import { cleanRaftSize } from "../items/raft.js";
import { cleanWater, waterCap } from "../items/water.js";
import { cleanCamps, cleanLegacyGift } from "./legacy.js";
import { newGame } from "./state.js";
import { cleanUsed } from "../world/depletion.js";
import { cleanCampSense } from "../planning/camp-sense.js";
import { cleanOrder, cleanQueue, cleanTask } from "../planning/party.js";
import { inside, nearTile, tile, walkable } from "../world/gen.js";
import { ESCAPE_SIGNALS } from "../world/ship.js";
import Sites from "../world/sites.js";

const num = (n, d) => Number.isFinite(n) ? clamp(Math.round(n), 0, MAX_NEED) : d;

// Batches from a save, reconciled with inv (the total): counts are kept oldest first and trimmed or topped up (fresh) to match it.
// A pre-batches save has only fresh[k] (when the raw stock began): that plus inv[k] becomes one batch; no stamp at all counts as fresh.
function cleanBatches(s, out, time) {
  const batches = emptyBatches();
  for (const k of PERISH) {
    let list = (Array.isArray(s.batches?.[k]) ? s.batches[k] : [])
      .filter(b => Array.isArray(b) && isInt(b[0]) && b[0] > 0 && isInt(b[1]))
      .map(b => [Math.min(b[0], 99), clamp(b[1], 0, time)]).sort((a, b) => a[1] - b[1]);
    if (!list.length && out.inv[k] > 0) list = [[out.inv[k], isInt(s.fresh?.[k]) ? clamp(s.fresh[k], 0, time) : time]];
    while (list.length > MAX_BATCHES) { list[0][0] += list[1][0]; list.splice(1, 1); } // merge the oldest, keeping its time, as stock() does
    let total = list.reduce((n, b) => n + b[0], 0);
    while (total > out.inv[k] && list.length) { const take = Math.min(list[0][0], total - out.inv[k]); list[0][0] -= take; total -= take; if (!list[0][0]) list.shift(); }
    if (total < out.inv[k]) list.push([out.inv[k] - total, time]);
    while (list.length > MAX_BATCHES) { list[0][0] += list[1][0]; list.splice(1, 1); }
    batches[k] = list;
  }
  return batches;
}

const cleanRacks = (v, world) => [...new Map((Array.isArray(v) ? v : [])
  .filter(p => Array.isArray(p) && inside(world, p[0], p[1]) && walkable(world, p[0], p[1]))
  .map(p => [p[0] + "," + p[1], [p[0], p[1]]])).values()].slice(-MAX_RACKS);

// Food on a rack: only where a rack stands, raw kinds only, done no further off than a fresh hang (rain only ever holds it there).
const cleanDrying = (v, racks, time) => (Array.isArray(v) ? v : [])
  .filter(d => d && RAW.includes(d.kind) && isInt(d.n) && d.n > 0 && isInt(d.done) && racks.some(([x, y]) => x === d.x && y === d.y))
  .map(d => ({ x: d.x, y: d.y, kind: d.kind, n: Math.min(d.n, 99), done: Math.min(d.done, time + DRY_TICKS) })).slice(-12);

// Traps from a save: a known kind on a tile it could be set on, one to a tile, at most MAX_TRAPS. A save from before traps has none.
const cleanTraps = (v, world, time) => [...new Map((Array.isArray(v) ? v : [])
  .filter(t => t && TRAPS[t.kind] && inside(world, t.x, t.y) && isInt(t.set) && isInt(t.uses) && t.uses > 0
    && (t.kind === "snare" ? ["F", "G"].includes(tile(world, t.x, t.y)) : walkable(world, t.x, t.y) && nearTile(world, t.x, t.y, "W")))
  .map(t => { const set = clamp(t.set, 0, time); return [t.x + "," + t.y, { x: t.x, y: t.y, kind: t.kind, set, checked: isInt(t.checked) ? clamp(t.checked, 0, set) : set, uses: clamp(t.uses, 1, TRAPS[t.kind].uses) }]; })).values()].slice(-MAX_TRAPS);

// Buildings from a save: only where they could stand, one to a tile, capped. A save from before
// buildings has none of these fields and simply starts with none (no SAVE_V bump, like traps).
const cleanPairs = (v, world, max, ground) => [...new Map((Array.isArray(v) ? v : [])
  .filter(p => Array.isArray(p) && inside(world, p[0], p[1]) && walkable(world, p[0], p[1]) && (!ground || ground.includes(tile(world, p[0], p[1]))))
  .map(p => [p[0] + "," + p[1], [p[0], p[1]]])).values()].slice(-max);

// Stored food: known perishable kinds, batches [count, stocked, put-in] with stocked <= put-in <= now,
// trimmed to the pit's capacity from the newest end so the oldest (most urgent) is never silently dropped.
function cleanStores(v, world, time) {
  const out = [], seen = new Set();
  for (const t of Array.isArray(v) ? v : []) {
    if (!t || !inside(world, t.x, t.y) || !BUILDINGS.storage.ground.includes(tile(world, t.x, t.y)) || seen.has(t.x + "," + t.y)) continue;
    seen.add(t.x + "," + t.y);
    const food = {}; let total = 0;
    for (const k of PERISH) {
      const list = (Array.isArray(t.food?.[k]) ? t.food[k] : [])
        .filter(b => Array.isArray(b) && isInt(b[0]) && b[0] > 0 && isInt(b[1]) && isInt(b[2]))
        .map(b => { const at = clamp(b[2], 0, time); return [Math.min(b[0], STORE_CAP), clamp(b[1], 0, at), at]; })
        .sort((a, b) => a[1] - b[1]);
      while (list.length > MAX_BATCHES) { list[0][0] += list[1][0]; list.splice(1, 1); }
      if (list.length) { food[k] = list; total += list.reduce((n, b) => n + b[0], 0); }
    }
    while (total > STORE_CAP) { // trim the newest batch across kinds
      let newest = null;
      for (const [k, list] of Object.entries(food)) for (const b of list) if (!newest || b[1] > newest.b[1]) newest = { k, b };
      const take = Math.min(newest.b[0], total - STORE_CAP); newest.b[0] -= take; total -= take;
      if (!newest.b[0]) { food[newest.k] = food[newest.k].filter(b => b !== newest.b); if (!food[newest.k].length) delete food[newest.k]; }
    }
    out.push({ x: t.x, y: t.y, food });
    if (out.length >= BUILDINGS.storage.max) break;
  }
  return out;
}

const cleanGardens = (v, world, time) => [...new Map((Array.isArray(v) ? v : [])
  .filter(t => t && inside(world, t.x, t.y) && BUILDINGS.garden.ground.includes(tile(world, t.x, t.y)))
  .map(t => {
    const planted = isInt(t.planted) ? clamp(t.planted, 0, time) : null;
    const done = planted == null ? null : Number.isFinite(t.done) ? clamp(t.done, planted, time + GROW_TICKS) : planted + GROW_TICKS;
    return [t.x + "," + t.y, { x: t.x, y: t.y, planted, done }];
  })).values()].slice(-BUILDINGS.garden.max);

// One actor from a save: every personal field checked or defaulted, exactly as
// the flat hero was before actors[]. raw is the saved actor, or the whole old
// flat state for a pre-Companion save.
function cleanActor(raw, world, time, id, heroChar) {
  const s = raw && typeof raw === "object" ? raw : {};
  const out = makeActor(s.char, world.start[0], world.start[1], id);
  if (inside(world, s.x, s.y) && walkable(world, s.x, s.y)) { out.x = s.x; out.y = s.y; }
  out.hp = isInt(s.hp) ? clamp(s.hp, 0, out.max) : out.max;
  for (const k of ["hunger", "thirst", "warmth", "energy"]) out[k] = num(s[k], out[k]);
  out.injury = level(s.injury); out.illness = level(s.illness); out.sick = Cd.cleanSick(s.sick, time, out.illness); // additive: an old save's illness starts its clock now, cause unknown
  for (const k of Object.keys(out.inv)) out.inv[k] = isInt(s.inv?.[k]) ? clamp(s.inv[k], 0, 99) : 0;
  out.tools = cleanTools(s); // a pre-tools save's spear: true becomes full uses; no tools at all is none had
  out.campTry = isInt(s.campTry) && s.campTry > 0 ? s.campTry : 0; out.dressTry = isInt(s.dressTry) && s.dressTry > 0 ? s.dressTry : 0; out.healTry = isInt(s.healTry) && s.healTry > 0 ? s.healTry : 0; out.debt = Cd.cleanDebt(s.debt); out.wet = num(s.wet, 0); out.stiff = isInt(s.stiff) && s.stiff > 0 ? s.stiff : 0;
  out.gear = [...new Set(Array.isArray(s.gear) ? s.gear : [])].filter(g => typeof g === "string" && Object.hasOwn(GARMENTS, g)).slice(0, 8);
  if (s.worn && typeof s.worn === "object") for (const slot of SLOTS) out.worn[slot] = GARMENTS[s.worn[slot]]?.slot === slot ? s.worn[slot] : s.worn[slot] === null ? null : out.worn[slot]; // old saves keep their background's clothes
  out.wear = cleanWear(s.wear, [...new Set([...SLOTS.map(k => out.worn[k]).filter(Boolean), ...out.gear])]); // old saves: clothes unworn
  out.batches = cleanBatches(s, out, time);
  out.water = cleanWater(s.water, waterCap(out));
  out.torchUntil = isInt(s.torchUntil) && s.torchUntil > time ? Math.min(s.torchUntil, time + TORCH_TICKS) : 0; // a save from before torches has none lit
  out.mood = Mood.cleanMood(s.mood); out.effects = Mood.cleanEffects(s.effects, time); out.meals = Mood.cleanMeals(s.meals, time, FOOD); out.lastRest = Number.isFinite(s.lastRest) ? clamp(s.lastRest, 0, HUT_REST) : null; // additive: an old save starts steady, no effects, no meals remembered
  out.omens = Dreams.cleanOmens(s.omens, time, dayNum(time)); // additive: an old save has dreamed nothing recorded and seen no omen
  out.xp = Ch.cleanXp(s.xp, out.char); out.lessons = Ch.cleanLessons(s.lessons);
  out.rel = cleanRel(s.rel, out.char, heroChar); // additive: an old save starts from trait/background defaults
  out.stance = ["follow", "work", "guard"].includes(s.stance) ? s.stance : "follow"; // additive (C4): old saves follow
  out.campSense = cleanCampSense(s.campSense); // additive (M7): no lessons learned yet
  out.task = cleanTask(s.task, time); out.order = cleanOrder(s.order, time); // additive (C4): idle, no orders
  out.queue = cleanQueue(s.queue); // additive: an old save has nothing lined up
  out.deathCause = out.hp <= 0 && typeof s.deathCause === "string" ? s.deathCause.slice(0, 60) : null;
  out.fate = ["rescued", "deserted"].includes(s.fate) && out.hp > 0 ? s.fate : null; // additive (C6/L3): boarded or gone
  out.fateAt = out.fate && isInt(s.fateAt) ? clamp(s.fateAt, 0, time) : null;
  out.askWaitAt = isInt(s.askWaitAt) && s.askWaitAt >= 0 && s.askWaitAt <= time ? s.askWaitAt : null; // additive (#168): old saves may be asked at once
  return out;
}

// Validate stored state against the world (also used when loading a save).
export function cleanState(v, world) {
  const s = v && typeof v === "object" ? v : {};
  // Living cap, dead kept (C3b): at most PARTY_CAP living actors load, plus
  // the dead (bounded), so a recruit who took a dead companion's slot survives
  // a reload; a fourth living actor in a damaged save is dropped.
  const rawAll = Array.isArray(s.actors) ? s.actors.filter(a => a && typeof a === "object") : [];
  let living = 0;
  const rawActors = rawAll.filter(a => (Number.isFinite(a.hp) && a.hp <= 0) || ++living <= PARTY_CAP).slice(0, 8);
  const out = newGame(world, rawActors[0]?.char ?? s.char);
  out.time = isInt(s.time) && s.time >= 0 ? s.time : 0;
  // No actors[]: an old flat save, whose root is the hero. Ids are kept when
  // they are unique integers, else renumbered in party order.
  out.actors = (rawActors.length ? rawActors : [s]).map((raw, i) => cleanActor(raw, world, out.time, isInt(raw.id) && raw.id >= 0 ? raw.id : i, (rawActors[0] || s)?.char));
  if (new Set(out.actors.map(a => a.id)).size !== out.actors.length) out.actors.forEach((a, i) => a.id = i);
  out.conduct = cleanConduct(s.conduct); out.ration = cleanRation(s.ration); // additive: an old save starts fair, sharing equally
  out.newcomer = cleanNewcomer(s.newcomer, out.time, out.actors[0]?.char); // additive: nobody waiting in an old save
  out.partyLog = cleanPartyLog(s.partyLog, out.time); // additive (C6): an old save remembers nothing yet
  out.rescue = cleanRescue(s.rescue, out.time); // additive (C6): no boat waiting in an old save
  out.ending = cleanEnding(s.ending);
  out.crisis = cleanCrisis(s.crisis, out.time); // additive (L3): no crisis in an old save
  out.fires = (Array.isArray(s.fires) ? s.fires : []).filter(f => f && inside(world, f.x, f.y) && isInt(f.until)).map(f => f.signal === true ? { x: f.x, y: f.y, until: f.until, signal: true } : { x: f.x, y: f.y, until: f.until }).slice(-6); // signal is additive: an old save's fires load as campfires
  out.shelters = (Array.isArray(s.shelters) ? s.shelters : []).filter(p => typeof p === "string" && /^\d+,\d+$/.test(p)).slice(-6);
  out.signalDays = (Array.isArray(s.signalDays) ? s.signalDays : []).filter(isInt).slice(-ESCAPE_SIGNALS);
  out.mirrorDay = isInt(s.mirrorDay) && s.mirrorDay > 0 ? s.mirrorDay : 0; // additive: an old save has flashed no mirror
  out.legacyGift = cleanLegacyGift(s.legacyGift); // additive: an old save inherited nothing recorded
  out.beds = (Array.isArray(s.beds) ? s.beds : []).filter(p => typeof p === "string" && /^\d+,\d+$/.test(p)).slice(-6);
  out.huts = [...new Set((Array.isArray(s.huts) ? s.huts : []).filter(p => out.shelters.includes(p)))].slice(-BUILDINGS.hut.max);
  out.tentUp = cleanTentUp(s.tentUp, out.shelters); // additive: an old save sleeps one, uninsulated
  out.stores = cleanStores(s.stores, world, out.time);
  out.firepits = cleanPairs(s.firepits, world, BUILDINGS.firepit.max, BUILDINGS.firepit.ground)
    .map(([x, y]) => { const old = (Array.isArray(s.firepits) ? s.firepits : []).find(p => Array.isArray(p) && p[0] === x && p[1] === y); const lv = clamp(isInt(old?.[2]) ? old[2] : 1, 1, 3); return lv > 1 ? [x, y, lv] : [x, y]; });
  out.lookouts = cleanPairs(s.lookouts, world, BUILDINGS.lookout.max, BUILDINGS.lookout.ground);
  out.gardens = cleanGardens(s.gardens, world, out.time);
  out.benches = cleanPairs(s.benches, world, BUILDINGS.bench.max, BUILDINGS.bench.ground); // a save from before workbenches has none
  out.raft = s.raft && inside(world, s.raft.x, s.raft.y) && walkable(world, s.raft.x, s.raft.y) && isInt(s.raft.hull) && s.raft.hull > 0
    ? { x: s.raft.x, y: s.raft.y, hull: clamp(s.raft.hull, 1, 100), size: cleanRaftSize(s.raft.size) } : null; // additive: an old save has no raft, or the base size
  out.racks = cleanRacks(s.racks, world);
  out.drying = cleanDrying(s.drying, out.racks, out.time);
  out.traps = cleanTraps(s.traps, world, out.time);
  out.sites = Sites.cleanSites(s.sites); // a save from before sites has found none of them
  out.predators = cleanPredators(s.predators, out.time); // a save from before predators has seen no sign of them
  out.dog = cleanDog(s.dog, world, out.time, out.wseed); // additive: a save from before the dog has a wild one still to come
  out.milestones = Dreams.cleanMilestones(s.milestones, dayNum(out.time));
  if (!Array.isArray(s.milestones)) { // a save from before milestones: mark what the standing state proves, silently (no mood, no log), thresholds at their own day
    const day = dayNum(out.time);
    Dreams.checkMilestones(out, { ...milestoneFacts(out, world), winter: day >= 91 }, day, { day7: 7, day30: 30, day100: 100, winter: 91 }); // past day 91 he has seen a winter, whatever season the save sits in
  }
  out.camps = cleanCamps(s.camps, world);
  out.used = cleanUsed(s.used, out.time);
  out.escaped = s.escaped === true;
  const anyAlive = out.actors.some(a => a.hp > 0 && !a.fate);
  out.over = s.over === true || !anyAlive || out.escaped;
  if (out.over) out.rescue = null;
  if (!out.over) promoteNext(out); // a hero saved dead beside a living companion hands over control
  out.cause = out.over && typeof s.cause === "string" ? s.cause.slice(0, 60) : !anyAlive && !out.escaped ? "died" : null;
  return out;
}
