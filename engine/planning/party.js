// Planner per actor and coordination (plan.md Companion C4): each companion
// chooses work from their own needs, traits (caution, skills) and stance —
// follow mirrors the hero, work takes party jobs and reports, guard/rest
// keeps camp, tends the fire and heals. Coordination is task claims: no
// duplicated work, claims expire, ties break by skill then need then id, and
// nobody waits on a claim older than a turn (they take the next job instead).
// Roles fall out of skill scoring (the fisher fishes, the builder builds),
// the worst-off party member is helped first, and gather claims are per tile
// so two actors never strip one spot. Decision only: engine/run/party.js
// executes the chosen task tick by tick. No DOM, no rolls — deterministic.
import { actorName, actorView, aliveActors, heroOf, isAlive } from "../actors/actor.js";
import { willHelp } from "../actors/bond.js";
import Ch from "../character/character.js";
import { isNight } from "../core/clock.js";
import { clamp, isInt } from "../core/util.js";
import { weatherOf } from "../core/weather.js";
import { BUILDINGS, TENT_EXPAND, TENT_INSULATE, buildHave, canPayBuild, gardenRipe, storedCount, tentCapAt, tentInsAt } from "../items/buildings.js";
import { FIRE_LOW, WOOD } from "../items/fire.js";
import Items from "../items/items.js";
import { hasTool, toolUses } from "../items/tools.js";
import { carried, waterCap } from "../items/water.js";
import { fireNear } from "../world/camp.js";
import { stockCap, usedAt } from "../world/depletion.js";
import { atKind, findNear, findWhere, homeShelter } from "../world/targets.js";
import { QUEUE_KINDS, QUEUE_MAX } from "../actors/queue.js";
import { campCentre, campDuplicate, campPlacement, structuresOf } from "./camp-sense.js";

// Followers (todo #7): how close they keep, how far from the hero they will go
// for an odd job while the hero stays put, and how that job reads.
export const FOLLOW_SLACK = 1;
export const HELP_RANGE = 3;
export const LENDING = "lending a hand";
export const CLAIM_TTL = 24; // a claim older than a turn (one command's budget) is ignored
export const ACT_SKILL = { fish: "fishing", hunt: "hunting", forage: "foraging", chop: "building",
  gather: "foraging", dig: "foraging", fire: "firemaking", stoke: "firemaking", shelter: "building",
  bed: "building", rack: "building", bench: "building", storage: "building", firepit: "building",
  hearth: "building", hut: "building", expand: "building", insulate: "building", garden: "building", lookout: "building", cook: "cooking",
  treat: "medicine", spear: "crafting", make: "crafting", repair: "crafting", check: "hunting" };
export const ACT_LABEL = { goto: "walking", wait: "waiting", sleep: "sleeping", eat: "eating",
  drink: "drinking", fill: "fetching water", fish: "fishing", hunt: "hunting", forage: "foraging",
  chop: "chopping wood", gather: "gathering stones", dig: "digging clay", fire: "lighting a fire",
  stoke: "tending the fire", shelter: "building a shelter", bed: "laying a bed", rack: "building a rack",
  bench: "building a workbench", storage: "digging a storage pit", firepit: "ringing a firepit",
  hearth: "upgrading the firepit", hut: "upgrading the shelter", expand: "expanding the tent", insulate: "insulating the tent", garden: "digging a garden plot",
  lookout: "building a lookout", cook: "cooking", treat: "treating wounds", spear: "carving a spear",
  make: "making gear", repair: "mending gear", check: "checking traps", dry: "hanging food to dry",
  collect: "collecting dried food", stash: "stashing food", retrieve: "fetching stored food",
  plant: "planting berries", harvest: "harvesting the garden", search: "searching", help: "helping",
  share: "sharing supplies" };
export const taskLabel = task => task ? (ACT_LABEL[task.act] || task.act) + (task.reason ? " — " + task.reason : "") : "idle";
// How far through their task a companion is, 0..1, for the progress ring
// on the map and party chip. Null when there is nothing to show (no task,
// or waiting — waiting is idle, not work). Travel (and chasing a help/share
// target) counts steps taken against steps still to go; work counts ticks
// spent of the task's total. Tasks saved before total existed fall back to
// elapsed-since-assigned, so the ring still moves sensibly. Never NaN.
export function taskProgress(actor, time = 0) {
  const t = actor?.task;
  if (!t || t.act === "wait") return null;
  const travelling = t.phase === "travel" || ["goto", "help", "share"].includes(t.act);
  if (travelling && t.x != null && t.y != null && Number.isFinite(actor.x) && Number.isFinite(actor.y)) {
    const left = Math.abs(actor.x - t.x) + Math.abs(actor.y - t.y), trek = Math.max(0, t.trek || 0);
    if (left > 0 || trek > 0) return clamp(trek / (trek + left), 0, 1);
  }
  const left = Math.max(0, t.left || 0);
  const total = t.total > 0 ? t.total : left + Math.max(0, time - (t.at ?? time));
  return total > 0 ? clamp(1 - left / total, 0, 1) : 0;
}
const dist = (a, b) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
const skillOf = (actor, act) => ACT_SKILL[act] ? Ch.levelOf(actor.xp?.[ACT_SKILL[act]]) : 0;
const worstNeed = a => Math.min(a.hunger ?? 80, a.thirst ?? 80, a.warmth ?? 80, a.energy ?? 80);

// Saved task/order validation (additive fields; an old save has neither).
export function cleanTask(v, time = 0) {
  if (!v || typeof v !== "object" || typeof v.act !== "string" || !ACT_LABEL[v.act]) return null;
  const str = (x, n) => typeof x === "string" ? x.slice(0, n) : null;
  return { act: v.act, reason: str(v.reason, 60) || "", claim: str(v.claim, 60),
    x: isInt(v.x) ? v.x : null, y: isInt(v.y) ? v.y : null, item: str(v.item, 30),
    phase: v.phase === "travel" ? "travel" : "work",
    left: isInt(v.left) ? clamp(v.left, 0, 48) : 1, wait: isInt(v.wait) ? clamp(v.wait, 0, 4) : 0,
    trek: isInt(v.trek) ? clamp(v.trek, 0, 99) : 0,
    total: isInt(v.total) && v.total > 0 ? clamp(v.total, 1, 48) : null,
    at: isInt(v.at) ? clamp(v.at, 0, time) : time,
    until: isInt(v.until) ? clamp(v.until, time, time + CLAIM_TTL) : time + CLAIM_TTL,
    ordered: v.ordered === true, helpId: isInt(v.helpId) ? v.helpId : null,
    receive: v.receive === true }; // share task where the actor is fed, not feeding (#182)
}
export function cleanOrder(v, time = 0) {
  if (!v || typeof v !== "object" || !["do", "go", "rest", "share", "feed", "split"].includes(v.kind)) return null;
  const str = (x, n) => typeof x === "string" ? x.slice(0, n) : null;
  return { kind: v.kind, act: str(v.act, 30), to: str(v.to, 30), at: isInt(v.at) ? clamp(v.at, 0, time) : time,
    ...(v.together === true && { together: true }) };
}

export function cleanQueue(v) {
  return (Array.isArray(v) ? v : []).map(e => cleanOrder(e)).filter(e => e && QUEUE_KINDS.includes(e.kind))
    .slice(0, QUEUE_MAX).map(({ kind, act, to }) => ({ kind, act, to }));
}

// Claims currently held by busy actors (hero included), fresh ones only: a
// claim past its expiry, or older than a turn, blocks nobody.
export function freshClaims(s, exceptId = null) {
  const out = new Map();
  for (const a of aliveActors(s)) {
    if (a.id === exceptId || !a.task?.claim) continue;
    if (s.time - (a.task.at ?? s.time) > CLAIM_TTL || (a.task.until ?? Infinity) < s.time) continue;
    out.set(a.task.claim, a.id);
  }
  return out;
}

// Resolve contested top choices: winner by skill, then need (lower is
// worse off), then id. Losers fall to their next candidate; a candidate
// whose claim is already taken is dropped, never waited on — so two actors
// each wanting the other's job both simply get on with their own, and a
// mutual wait cannot deadlock. entries: [{ actor, candidates }].
export function resolveClaims(entries, taken = new Map()) {
  const assigned = new Map(), claimed = new Map(taken);
  const pool = entries.map(e => ({ actor: e.actor, list: [...e.candidates] }));
  for (let guard = 0; guard < 64; guard++) {
    const open = pool.filter(p => !assigned.has(p.actor.id));
    if (!open.length) break;
    for (const p of open) while (p.list.length && p.list[0].claim && claimed.has(p.list[0].claim)
      && claimed.get(p.list[0].claim) !== p.actor.id) p.list.shift();
    const tops = open.filter(p => p.list.length);
    if (!tops.length) break;
    const byClaim = new Map();
    for (const p of tops) {
      const key = p.list[0].claim || "personal:" + p.actor.id;
      if (!byClaim.has(key)) byClaim.set(key, []);
      byClaim.get(key).push(p);
    }
    let progressed = false;
    for (const group of byClaim.values()) {
      group.sort((a, b) => (b.list[0].skill || 0) - (a.list[0].skill || 0)
        || (a.list[0].need ?? 80) - (b.list[0].need ?? 80) || a.actor.id - b.actor.id);
      const winner = group[0];
      assigned.set(winner.actor.id, winner.list[0]);
      if (winner.list[0].claim) claimed.set(winner.list[0].claim, winner.actor.id);
      progressed = true;
      for (const loser of group.slice(1)) loser.list.shift(); // next job, no waiting
    }
    if (!progressed) break;
  }
  return assigned;
}

const APPROACH = { fish: "fishing", hunt: "game", forage: "forage", chop: "forest", gather: "stones",
  dig: "clay", drink: "drink", fill: "drink", cook: "fire", stoke: "fire", check: "trap",
  dry: "rack", collect: "rack", stash: "storage", retrieve: "storage", plant: "gardenempty",
  harvest: "gardenripe", search: "site", signal: "rocks", flash: "rocks" };
const GATHER = ["fish", "hunt", "forage", "chop", "gather", "dig"];

// What a camp build costs, for sharing: companions pool what they carry (the hero's pack is never touched),
// so a builder takes the shortfall from the others' packs at the site (pullMaterials, called from run/party.js).
const BUILD_NEEDS = { shelter: { wood: WOOD.shelter }, bed: { leaves: 4 }, rack: { wood: WOOD.rack }, fire: { wood: WOOD.fire },
  stoke: { wood: WOOD.stoke }, hut: BUILDINGS.hut.make, firepit: BUILDINGS.firepit.make, bench: BUILDINGS.bench.make,
  storage: BUILDINGS.storage.make, garden: BUILDINGS.garden.make, lookout: BUILDINGS.lookout.make };
export function buildNeeds(s, act, at) {
  if (BUILD_NEEDS[act]) return BUILD_NEEDS[act];
  if (act === "expand" && at) return TENT_EXPAND[tentCapAt(s, at.x, at.y) + 1] || null;
  if (act === "insulate" && at) return TENT_INSULATE[tentInsAt(s, at.x, at.y)]?.make || null;
  return null;
}

// Ranked candidate jobs for one actor. Pure reading of state + world.
export function candidatesFor(s, actor, world, { heroMoving = false } = {}) {
  const view = actorView(s, actor), hero = heroOf(s), party = aliveActors(s);
  const stance = actor.stance || "follow", inv = actor.inv || {};
  const cautious = actor.char?.traits?.includes("cautious"), reckless = actor.char?.traits?.includes("reckless");
  const margin = (cautious ? 8 : 0) - (reckless ? 8 : 0); // caution acts sooner
  const night = isNight(s.time), dusk = !night && isNight(s.time + 4 + Math.max(0, (actor.char?.int ?? 3) - 3));
  const out = [];
  const add = (act, score, reason, opts = {}) => {
    if (!world && act !== "wait") return;
    out.push({ act, score, reason, skill: skillOf(actor, act), need: opts.need ?? worstNeed(actor),
      claim: opts.claim ?? null, x: opts.x ?? null, y: opts.y ?? null, item: opts.item ?? null,
      ordered: !!opts.ordered, helpId: opts.helpId ?? null, receive: !!opts.receive });
  };
  // Target tile for an approach act: nearest fitting tile nobody has claimed
  // and whose shared stock is not nearly stripped (C2 scaling does the rest).
  const target = (act, takenTiles) => {
    const kind = APPROACH[act];
    if (!kind || !world) return null;
    const free = (x, y) => atKind(view, world, kind, x, y) && !takenTiles.has(act + ":" + x + "," + y);
    const fresh = GATHER.includes(act)
      ? findWhere(world, view, (x, y) => free(x, y) && usedAt(s, act, x, y) < stockCap(s, act) * 0.75)
      : null;
    const t = fresh || findWhere(world, view, free);
    return t ? { x: t[0], y: t[1] } : null;
  };
  const takenTiles = new Set([...freshClaims(s, actor.id).keys()]);
  const job = (act, score, reason, opts = {}) => {
    if (["fire", "shelter", "bed", "rack", "bench", "storage", "firepit", "garden", "lookout"].includes(act)) {
      const dup = campDuplicate(s, actor, act); // M7: use/upgrade what stands
      if (dup) return add(dup.act, score, reason + "; " + dup.why.replace(/^No sense[^—]*— /, ""),
        { ...opts, x: dup.x, y: dup.y, claim: dup.act === "goto" ? null : "build:" + dup.act });
      const p = campPlacement(s, world, actor, act);
      return add(act, score, reason, { ...opts, x: p.x, y: p.y, claim: "build:" + act });
    }
    if (act === "hearth" || act === "hut" || act === "expand" || act === "insulate") {
      const p = structuresOf(s, act === "hearth" ? "firepit" : "shelter", actor)[0];
      return p ? add(act, score, reason, { ...opts, x: p.x, y: p.y, claim: "build:" + act }) : undefined;
    }
    const t = target(act, takenTiles);
    if (APPROACH[act] && !t && !(act === "drink" && carried(view).clean)) return;
    const claim = opts.claim ?? (GATHER.includes(act) && t ? act + ":" + t.x + "," + t.y
      : ["cook", "stoke", "check", "dry", "collect"].includes(act) && t ? act + ":" + t.x + "," + t.y : null);
    add(act, score - (t ? dist(actor, t) * 0.4 : 0), reason, { ...opts, x: t?.x ?? opts.x ?? null, y: t?.y ?? opts.y ?? null, claim });
  };
  const readyFood = Object.keys(Items).filter(k => Items[k].eat && !Items[k].eat.cooksTo && inv[k] > 0);
  const rawFood = Object.keys(Items).filter(k => Items[k].eat?.cooksTo && inv[k] > 0);
  const partyFood = party.reduce((n, a) => n + Object.keys(Items).filter(k => Items[k].eat).reduce((m, k) => m + (a.inv?.[k] || 0), 0), 0);
  const partyWood = party.reduce((n, a) => n + (a.inv?.wood || 0), 0);
  // Everything the companions carry between them, for deciding what the camp can build (the hero's pack is not counted).
  const pool = {};
  for (const a of party) if (a !== hero) for (const [k, n] of Object.entries(a.inv || {})) if (typeof n === "number") pool[k] = (pool[k] || 0) + n;
  const fire = structuresOf(s, "fire", actor)[0];
  const shelter = structuresOf(s, "shelter", actor)[0];

  // An accepted order from the hero outranks routine work, not survival.
  const order = actor.order;
  // "Together" (todo #6): everyone works the same spot, the nearest to the
  // hero that is not nearly stripped, so no claim is taken. When all of it is
  // run down, each falls back to the ordinary pick of their own tile.
  const spot = order?.together && world && GATHER.includes(order.act) ? findWhere(world, actorView(s, hero),
    (x, y) => atKind(view, world, APPROACH[order.act], x, y) && usedAt(s, order.act, x, y) < stockCap(s, order.act) * 0.75) : null;
  if (spot) add(order.act, 92, "together, as " + actorName(hero) + " asked", { ordered: true, x: spot[0], y: spot[1] });
  else if (order?.kind === "do" && order.act) job(order.act, 92, "as " + actorName(hero) + " asked", { ordered: true });
  else if (order?.kind === "go" && order.to && world) {
    const t = findNear(world, view, order.to);
    if (t) add("goto", 92, "as " + actorName(hero) + " asked", { x: t[0], y: t[1], ordered: true });
  } else if (order?.kind === "rest") add("sleep", 92, "resting as asked", { ordered: true, need: actor.energy });
  else if (order?.kind === "share") add("share", 92, "sharing as asked", { ordered: true, helpId: hero.id, x: hero.x, y: hero.y });
  else if (order?.kind === "feed") add("share", 92, "being fed first, as agreed", { ordered: true, helpId: hero.id, x: hero.x, y: hero.y, receive: true });

  // Urgent personal needs interrupt any stance (caution moves the line).
  if (actor.thirst < 50 + margin) job("drink", 120 - actor.thirst, "thirsty", { need: actor.thirst });
  if (actor.hunger < 50 + margin) {
    if (readyFood.length) add("eat", 118 - actor.hunger, "hungry", { need: actor.hunger });
    else if (rawFood.length && (fireNear(view) || inv.wood >= WOOD.fire)) job("cook", 112 - actor.hunger, "hungry, food is raw", { need: actor.hunger });
    else foodJob(110 - actor.hunger, "hungry", actor.hunger);
  }
  if ((actor.injury > 0 || actor.illness > 0) && (inv.herbs > 0 || inv.medicine > 0))
    add("treat", 105 + Math.max(actor.injury, actor.illness) * 8, "hurt", { need: 30 - Math.max(actor.injury, actor.illness) * 10 });
  else if (actor.injury >= 2 || actor.illness >= 2) job("forage", 100, "looking for herbs", { need: 20 });
  if (actor.energy < 32 + margin) sleepJob(112 - actor.energy, "worn out");
  if (actor.warmth < 42 + margin && !fireNear(view)) {
    if (fire && fire.d <= 8) add("goto", 104 - actor.warmth, "cold, the camp fire is near", { x: fire.x, y: fire.y, need: actor.warmth });
    else if (inv.wood >= WOOD.fire) job("fire", 104 - actor.warmth, "cold", { need: actor.warmth });
    else job("chop", 100 - actor.warmth, "cold, needs firewood", { need: actor.warmth });
  }
  function sleepJob(score, reason) {
    const home = world ? homeShelter(view, world) : null;
    add("sleep", score, reason, { x: home?.[0] ?? null, y: home?.[1] ?? null, need: actor.energy });
  }
  function foodJob(score, reason, need = actor.hunger) {
    // Roles by skill: the best food skill this actor has leads, stock and
    // night bend it (no hunting hurt, worn out or — if cautious — at night).
    const opts = [["fish", skillOf(actor, "fish") * 4], ["forage", skillOf(actor, "forage") * 4],
      ["hunt", skillOf(actor, "hunt") * 4 - (night && !reckless ? 14 : 0) - (actor.injury || actor.energy < 35 ? 30 : 0)]];
    for (const [act, bonus] of opts.sort((a, b) => b[1] - a[1])) job(act, score + bonus, reason, { need });
  }

  // Help whoever is worst off (bond decides whether they drop their work).
  const worst = party.filter(a => a !== actor && isAlive(a))
    .sort((a, b) => Math.min(worstNeed(a), 100 - Math.max(a.injury, a.illness) * 30) - Math.min(worstNeed(b), 100 - Math.max(b.injury, b.illness) * 30))[0];
  if (worst && willHelp(actor) && (worstNeed(worst) < 35 || worst.injury >= 2 || worst.hp < worst.max * 0.4)) {
    const item = worst.injury >= 2 && (inv.medicine > 0 ? "medicine" : inv.herbs > 0 ? "herbs" : null)
      || (worst.hunger < 40 && readyFood[0]) || null;
    if (item) add("help", 96, actorName(worst) + " is worst off", { item, helpId: worst.id, x: worst.x, y: worst.y, need: worstNeed(worst), claim: "help:" + worst.id });
    else if (worst.hunger < 40) foodJob(88, "food for " + actorName(worst), worst.hunger);
  }

  // Odd jobs for an idle follower: only what the party is short of, and only
  // where it can be done without straying from the hero.
  function lendAHand() {
    const before = out.length;
    const nearby = (act, score) => {
      const t = target(act, takenTiles);
      const stripped = t && GATHER.includes(act) && usedAt(s, act, t.x, t.y) >= stockCap(s, act) * 0.75;
      if (t && !stripped && dist(hero, t) <= HELP_RANGE) job(act, score, LENDING);
    };
    if (rawFood.length && fireNear(view)) nearby("cook", 62);
    if (waterCap(view) > carried(view).clean + carried(view).dirty) nearby("fill", 58);
    if (partyFood < party.length * 2) nearby("forage", 56);
    if (partyWood < party.length * 4) nearby("chop", 54);
    return out.length > before;
  }

  if (stance === "follow") {
    const follow = () => add("goto", 84, "following " + actorName(hero), { x: hero.x, y: hero.y });
    if (dist(actor, hero) > (heroMoving ? FOLLOW_SLACK : HELP_RANGE)) follow();
    else {
      const heroAct = hero.task?.act;
      if (heroAct && GATHER.includes(heroAct)) job(heroAct, 70, "helping " + actorName(hero));
      else if (heroAct && ["shelter", "bench", "storage", "rack", "hut", "firepit", "garden", "lookout", "bed"].includes(heroAct))
        job("chop", 68, "gathering for " + actorName(hero) + "'s building");
      else if (heroAct === "fire" || heroAct === "stoke") job("chop", 66, "firewood for the camp fire");
      else if (actor.energy < 45 || night) sleepJob(60, "resting beside " + actorName(hero));
      else if (!heroMoving && lendAHand()) { /* an odd job close by */ }
      else if (dist(actor, hero) > FOLLOW_SLACK) follow();
      else add("wait", 30, "with " + actorName(hero));
    }
  } else if (stance === "guard") {
    const centre = campCentre(s, actor) || actor;
    if (dist(actor, centre) > 3) add("goto", 86, "back to camp", { x: centre.x, y: centre.y });
    if (fire && fire.until - s.time <= FIRE_LOW + fire.d) {
      if (inv.wood >= WOOD.stoke) job("stoke", 90, "the fire is burning low");
      else job("chop", 82, "firewood for the camp fire");
    } else if (!fire && (night || dusk || actor.warmth < 55)) {
      if (inv.wood >= WOOD.fire) job("fire", 88, night ? "dark, camp needs a fire" : "night coming, camp needs a fire");
      else job("chop", 80, "firewood before dark");
    }
    if (actor.injury > 0 || actor.illness > 0 || actor.energy < 68) sleepJob(74, "resting and healing at camp");
    if (readyFood.length && actor.hunger < 65) add("eat", 72, "hungry", { need: actor.hunger });
    if (actor.thirst < 65) job("drink", 72, "thirsty", { need: actor.thirst });
    add("wait", 40, "keeping camp");
  } else { // work: party jobs on their own, reporting back in the log
    if (fire && fire.until - s.time <= FIRE_LOW + fire.d) {
      if (pool.wood >= WOOD.stoke) job("stoke", 86, "the fire is burning low");
      else job("chop", 80, "firewood for the camp fire");
    }
    if (!fire && (dusk || night) && shelter && shelter.d <= 8) {
      if (pool.wood >= WOOD.fire) job("fire", 84, "night coming, camp needs a fire");
      else job("chop", 78, "firewood before dark");
    }
    if ((!shelter || shelter.d > 8) && (dusk || night || ["cold", "storm", "thunder"].includes(weatherOf(s)))) {
      if (pool.wood >= WOOD.shelter) job("shelter", 88, "no shelter near camp"); // cover before dark outranks stocking up
      else job("chop", 80, "wood for a shelter");
    }
    if (partyFood < party.length * 2) foodJob(74, "the party is short of food");
    if (partyWood < party.length * 4) job("chop", 70 + skillOf(actor, "chop") * 3, "the party is short of wood");
    if (waterCap(view) > carried(view).clean + carried(view).dirty) job("fill", 62, "containers are not full");
    else if (actor.thirst < 70) job("drink", 64, "thirsty", { need: actor.thirst });
    if (readyFood.length && actor.hunger < 68) add("eat", 66, "hungry", { need: actor.hunger });
    if (rawFood.length >= 2 && fireNear(view)) job("cook", 64, "raw food to cook");
    // A camp with no shelter gets one before it is needed, from the wood the companions hold between them.
    if ((!shelter || shelter.d > 8) && pool.wood >= WOOD.shelter) job("shelter", 57, "the camp has no shelter yet");
    // Camp building and upgrades, camp sense permitting (job() redirects).
    if (shelter && shelter.d <= 8 && !(s.beds || []).includes(shelter.x + "," + shelter.y) && pool.leaves >= 4)
      job("bed", 58, "a bed in the shelter");
    if (shelter && !shelter.hut && canPayBuild(pool, BUILDINGS.hut.make)) job("hut", 56, "the shelter could be a hut");
    // Tent capacity: party bigger than the roof means someone sleeps rough —
    // expand the standing tent instead of a duplicate shelter (M7).
    if (shelter && shelter.d <= 8 && party.length > tentCapAt(s, shelter.x, shelter.y)
        && canPayBuild(pool, TENT_EXPAND[tentCapAt(s, shelter.x, shelter.y) + 1]))
      job("expand", 62, "the tent sleeps " + tentCapAt(s, shelter.x, shelter.y) + ", the party is " + party.length);
    if (shelter && shelter.d <= 8 && tentInsAt(s, shelter.x, shelter.y) < 2
        && ["cold", "storm", "thunder"].includes(weatherOf(s))
        && canPayBuild(pool, TENT_INSULATE[tentInsAt(s, shelter.x, shelter.y)].make))
      job("insulate", 50, "foul weather coming, the tent walls are thin");
    const pit = structuresOf(s, "firepit", actor)[0];
    if (!pit && shelter && canPayBuild(pool, BUILDINGS.firepit.make)) job("firepit", 54, "a stone firepit for the camp");
    else if (pit && pit.level < 3 && canPayBuild(inv, { clay: 4, bricks: 2 })) job("hearth", 52, "the firepit could be upgraded");
    if (!structuresOf(s, "bench", actor).some(r => r.d <= 8) && shelter && canPayBuild(pool, BUILDINGS.bench.make))
      job("bench", 50, "the camp needs a workbench");
    if (!structuresOf(s, "storage", actor).some(r => r.d <= 8) && shelter && canPayBuild(pool, BUILDINGS.storage.make))
      job("storage", 48, "the camp needs a storage pit");
    if (rawFood.length >= 3 && !structuresOf(s, "rack", actor).some(r => r.d <= 8) && pool.wood >= WOOD.rack)
      job("rack", 52, "raw food to dry");
    // The stone works (firepit 4, bench and storage pit 2 each) wait on stone nobody gathers on their own: somebody fetches it when the companions hold none to spare.
    if (shelter && shelter.d <= 8) {
      const needStones = Math.max(!pit ? BUILDINGS.firepit.make.stones : 0,
        !structuresOf(s, "bench", actor).some(r => r.d <= 8) ? BUILDINGS.bench.make.stones : 0,
        !structuresOf(s, "storage", actor).some(r => r.d <= 8) ? BUILDINGS.storage.make.stones : 0);
      if (needStones && buildHave(pool, "stones") < needStones) job("gather", 53 + skillOf(actor, "gather") * 3, "stones for the camp");
    }
    if ((s.drying || []).some(d => s.time >= d.done)) job("collect", 60, "dried food is ready");
    else if (rawFood.length >= 3 && structuresOf(s, "rack", actor).some(r => r.d <= 8)) job("dry", 58, "raw food to dry");
    if ((s.traps || []).some(t => s.time - t.set >= 12)) job("check", 60, "a trap has sat a while");
    if ((s.gardens || []).some(g => gardenRipe(s, g))) job("harvest", 62, "the garden is ripe");
    else if ((s.gardens || []).some(g => g.planted == null) && inv.berries >= 4) job("plant", 46, "the garden plot is empty");
    if (partyFood >= 6 && structuresOf(s, "storage", actor).some(r => r.d <= 8 && !r.full)) job("stash", 44, "surplus food to store");
    // Gear: a spear, a flask, a broken tool remade.
    if (!hasTool(view, "spear") && inv.wood >= WOOD.spear) add("spear", 56, "no spear in hand");
    if (!inv.flask && !inv.pot && inv.bamboo >= 1) add("make", 54, "nothing to carry water in", { item: "flask" });
    for (const k of ["spear", "axe", "knife", "line"]) if (toolUses(view, k) === 0) { add("make", 52, "a broken " + k, { item: k }); break; }
    if (night && fire && actor.energy < 72) sleepJob(58, "night, resting by the fire");
    // Keep busy by role when nothing presses.
    foodJob(36, "keeping the party fed");
    job("chop", 34 + skillOf(actor, "chop") * 3, "keeping the wood pile up");
    add("wait", 10, "nothing pressing");
  }
  // One candidate per claim (the best-scoring), ranked.
  const byClaim = new Map();
  for (const c of out) {
    const key = c.claim || c.act + ":" + (c.item || "");
    if (!byClaim.has(key) || c.score > byClaim.get(key).score) byClaim.set(key, c);
  }
  return [...byClaim.values()].sort((a, b) => b.score - a.score || a.act.localeCompare(b.act));
}

// Can this order be taken up at all right now (#183)? An order whose target
// does not exist or cannot be reached (go to an undiscovered wreck, fish
// with no water in range) must be dropped with a note, not left to fire
// much later. Mirrors the target rules in candidatesFor's job(): approach
// acts need a reachable fitting tile, builds always have a placement,
// hearth/hut need the structure they upgrade, the rest need no target.
export function orderFeasible(s, actor, world) {
  const order = actor?.order;
  if (!order) return true;
  if (!world) return order.kind !== "go" && order.kind !== "do";
  const view = actorView(s, actor);
  if (order.kind === "go") return !!order.to && !!findNear(world, view, order.to);
  if (order.kind !== "do" || !order.act) return true;
  if (["fire", "shelter", "bed", "rack", "bench", "storage", "firepit", "garden", "lookout"].includes(order.act)) return true;
  if (order.act === "hearth" || order.act === "hut" || order.act === "expand" || order.act === "insulate")
    return structuresOf(s, order.act === "hearth" ? "firepit" : "shelter", actor).length > 0;
  const kind = APPROACH[order.act];
  if (!kind) return true;
  if (order.act === "drink" && carried(view).clean) return true;
  return !!findWhere(world, view, (x, y) => atKind(view, world, kind, x, y));
}

// Move n of an item between packs, oldest food batches first, stamps kept.
export function moveItem(from, to, item, n) {
  const take = Math.min(n, from.inv?.[item] || 0);
  if (take <= 0) return 0;
  from.inv[item] -= take; to.inv[item] = (to.inv[item] || 0) + take;
  if (Items[item]?.life && Array.isArray(from.batches?.[item])) {
    to.batches = to.batches || {};
    const list = to.batches[item] = Array.isArray(to.batches[item]) ? to.batches[item] : [];
    let left = take;
    while (left > 0 && from.batches[item].length) {
      const b = from.batches[item][0], move = Math.min(left, b[0]);
      b[0] -= move; left -= move;
      const same = list.find(x => x[1] === b[1]);
      if (same) same[0] += move; else list.push([move, b[1]]);
      if (!b[0]) from.batches[item].shift();
    }
    list.sort((a, b) => a[1] - b[1]);
  }
  return take;
}

// Before a companion starts a camp build, they take what they lack from the other companions' packs (never the
// hero's), if together the companions can pay for it. Returns { ok, taken: [{ from, item, n }] }; nothing moves
// when the companions cannot pay between them, so a refused build costs nobody anything.
export function pullMaterials(s, actor, act, at) {
  const need = buildNeeds(s, act, at);
  if (!need || !actor) return { ok: true, taken: [] };
  actor.inv = actor.inv || {};
  const mates = aliveActors(s).slice(1).filter(a => a !== actor && isAlive(a));
  const between = { ...actor.inv };
  for (const a of mates) for (const [k, n] of Object.entries(a.inv || {})) if (typeof n === "number") between[k] = (between[k] || 0) + n;
  if (!canPayBuild(between, need)) return { ok: canPayBuild(actor.inv, need), taken: [] };
  const taken = [];
  for (const [m, n] of Object.entries(need)) {
    let short = n - buildHave(actor.inv, m);
    for (const a of mates) {
      if (short <= 0) break;
      const got = moveItem(a, actor, m, Math.min(short, a.inv?.[m] || 0));
      if (got > 0) { short -= got; taken.push({ from: a, item: m, n: got }); }
    }
  }
  return { ok: canPayBuild(actor.inv, need), taken };
}

// Assign jobs to the idle companions given, honouring fresh claims held by
// everyone else (the hero's current step included). Returns Map id -> job.
export function chooseAssignments(s, world, idle, opts) {
  const entries = idle.filter(a => isAlive(a)).map(actor => ({ actor, candidates: candidatesFor(s, actor, world, opts) }));
  return resolveClaims(entries, freshClaims(s));
}
