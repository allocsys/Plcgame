// Remains of earlier castaways (permadeath with legacy): the camp a dead castaway
// leaves, how it ages, what a successor inherits, and starting on the same island.
import { dogOf } from "../actors/dog.js";
import Ch from "../character/character.js";
import { DAY_LEN, dayNum } from "../core/clock.js";
import { clamp, isInt, seeded } from "../core/util.js";
import { BUILDINGS, GARDEN_YIELD, OVERRIPE, STORE_RATE, storedCount } from "../items/buildings.js";
import { GARMENTS, SLOTS, cleanWear } from "../items/clothing.js";
import { MAX_RACKS, emptyInv } from "../items/food.js";
import Items from "../items/items.js";
import { cleanTools } from "../items/tools.js";
import { MAX_TRAPS } from "../items/traps.js";
import { newGame } from "./state.js";
import { inside, walkable } from "../world/gen.js";
import Sites from "../world/sites.js";

// ---- Remains of earlier castaways (permadeath with legacy) ----
// When a permadeath castaway dies, a later one can wash up on the same island days to months afterwards. The dead one's camp is still out
// there: fires are long dead, beds have rotted, shelters have mostly come down (each leaves a little wood), food has spoiled, but hides,
// clothes, tools and some dry wood survive. A camp is found by walking next to it; its journal and remains come with it.
export const MAX_CAMPS = 4, MIN_GAP = 3, MAX_GAP = 150, SHELTER_LIFE = 60, WOOD_LIFE = 150;

export const cleanLoot = v => {
  const gear = [...new Set(Array.isArray(v?.gear) ? v.gear : [])].filter(g => typeof g === "string" && Object.hasOwn(GARMENTS, g)).slice(0, 8);
  return {
    inv: Object.fromEntries(Object.keys(emptyInv()).map(k => [k, isInt(v?.inv?.[k]) ? clamp(v.inv[k], 0, 99) : 0]).filter(([, n]) => n > 0)),
    gear, wear: cleanWear(v?.wear, gear), tools: cleanTools(v)
  };
};

// A predecessor's strongest skill (their journal's lesson at the grave), and what a new castaway
// inherits of it: a quarter of the top two skills' xp, capped at level 3, never below the new
// background's own start. Bounded on purpose: a head start, not a second life at full strength.
const bestSkill = xp => Ch.SKILLS.map(k => [k, Number.isFinite(xp?.[k]) ? xp[k] : 0]).sort((a, b) => b[1] - a[1])[0][0];

export const INHERIT_SHARE = 0.25, INHERIT_CAP = 90; // xpFor(3)

export function inheritedSkills(prev) {
  return Ch.SKILLS.map(k => [k, Math.min(INHERIT_CAP, Math.floor((Number.isFinite(prev?.xp?.[k]) ? prev.xp[k] : 0) * INHERIT_SHARE))])
    .filter(([, xp]) => xp >= 10).sort((a, b) => b[1] - a[1]).slice(0, 2)
    .map(([skill, xp]) => ({ skill, xp, level: Ch.levelOf(xp) }));
}

export const cleanLegacyGift = v => {
  if (!v || typeof v !== "object") return null;
  const skills = Object.fromEntries(Object.entries(v.skills && typeof v.skills === "object" ? v.skills : {})
    .filter(([k, xp]) => Ch.SKILLS.includes(k) && Number.isFinite(xp)).slice(0, 2).map(([k, xp]) => [k, clamp(Math.floor(xp), 0, INHERIT_CAP)]));
  const camp = Object.fromEntries(["shelters", "huts", "lookouts", "benches", "firepits", "stores", "gardens", "racks", "traps"]
    .map(k => [k, isInt(v.camp?.[k]) ? clamp(v.camp[k], 0, 12) : 0]));
  camp.raftHull = isInt(v.camp?.raftHull) ? clamp(v.camp.raftHull, 0, 100) : 0;
  camp.dog = v.camp?.dog === true;
  return { who: typeof v.who === "string" ? v.who.trim().slice(0, 30) || "A castaway" : "A castaway", skills, camp };
};

export function cleanCamps(v, world) {
  const text = (t, n) => typeof t === "string" ? t.trim().slice(0, n) : "";
  return (Array.isArray(v) ? v : []).filter(c => c && typeof c === "object" && inside(world, c.x, c.y) && walkable(world, c.x, c.y)).slice(-MAX_CAMPS).map(c => ({
    x: c.x, y: c.y, who: text(c.who, 30) || "A castaway", bg: Object.hasOwn(Ch.BACKGROUNDS, c.bg) ? c.bg : "castaway", days: isInt(c.days) && c.days > 0 ? Math.min(c.days, 99999) : 1,
    cause: text(c.cause, 60) || "died", died: isInt(c.died) && c.died >= 0 ? c.died : 0, journal: (Array.isArray(c.journal) ? c.journal : []).map(l => text(l, 160)).filter(Boolean).slice(0, 6),
    found: c.found === true, party: c.party === true, loot: c.found === true ? cleanLoot(null) : cleanLoot(c.loot), spoiled: c.found === true ? 0 : isInt(c.spoiled) ? clamp(c.spoiled, 0, 999) : 0,
    skill: Ch.SKILLS.includes(c.skill) ? c.skill : bestSkill(Ch.startXp({ bg: Object.hasOwn(Ch.BACKGROUNDS, c.bg) ? c.bg : "castaway" })),
    respectsDay: isInt(c.respectsDay) && c.respectsDay > 0 ? c.respectsDay : 0
  }));
}

// The camp a dead castaway leaves: where they fell, what they carried and wore, and the journal.
export function campOf(s, journal) {
  const gear = [...new Set([...(s.gear || []), ...SLOTS.map(k => s.worn?.[k]).filter(Boolean)])].slice(0, 8);
  return {
    x: s.x, y: s.y, who: s.char?.name || "A castaway", bg: s.char?.bg || "castaway", days: dayNum(s.time), cause: s.cause || "died", died: s.time,
    journal: (journal || []).slice(0, 6), found: false, skill: bestSkill(s.xp), respectsDay: 0, loot: cleanLoot({ inv: s.inv, gear, wear: s.wear, tools: s.tools, spear: s.spear }), spoiled: 0
  };
}

// Time passes over a camp that has not been found: food rots, dry wood slowly goes, hides keep.
export function ageCamp(c, gap) {
  if (c.found) return c;
  const inv = {}; let spoiled = c.spoiled || 0;
  for (const [k, n] of Object.entries(c.loot.inv)) {
    if (Items[k].ages === "keep") inv[k] = n;
    else if (Items[k].ages === "decay") { const keep = Math.floor(n * Math.max(0.3, 1 - gap / DAY_LEN / WOOD_LIFE)); if (keep) inv[k] = keep; }
    else spoiled += n;
  }
  // A party grave aged into a successor's legacy is a predecessor's camp
  // again, not this party's grave (#187).
  return { ...c, party: false, spoiled: Math.min(999, spoiled), loot: { ...c.loot, inv } };
}

// A new castaway on the same island, `gapDays` after the last one died (clamped to MIN_GAP..MAX_GAP), at the start of that day. Needs
// and skills are the new character's own; the old camp, aged, waits somewhere out there. prev is the dead castaway's final state.
export function legacyGame(world, char, prev, gapDays, journal) {
  const days = clamp(isInt(gapDays) ? gapDays : 30, MIN_GAP, MAX_GAP), g = newGame(world, char);
  g.time = (Math.floor(prev.time / DAY_LEN) + days) * DAY_LEN;
  const gap = g.time - prev.time, rng = seeded((isInt(world.seed) ? world.seed : 1) + prev.time), camp = campOf(prev, journal);
  const keep = clamp(1 - gap / DAY_LEN / SHELTER_LIFE, 0, 1), old = prev.shelters || [];
  g.shelters = old.filter(() => rng() < keep).slice(-6); // the rest came down (their wood lies about the camp); beds rotted, fires are long out
  // Drying racks weather like shelters. What hung on one that still stands has long since dried, unless it hung so long it rotted too.
  g.racks = (prev.racks || []).filter(() => rng() < keep).slice(-MAX_RACKS);
  g.drying = (prev.drying || []).filter(d => g.racks.some(([x, y]) => x === d.x && y === d.y) && d.done + Items.dried.life.gone > g.time);
  camp.spoiled = Math.min(999, camp.spoiled + (prev.drying || []).filter(d => !g.drying.includes(d)).reduce((n, d) => n + d.n, 0));
  // Traps weather like racks, and lose a use for every month left out; what is left stands sprung and empty, set afresh from the day he lands.
  g.traps = (prev.traps || []).filter(() => rng() < keep)
    .map(t => ({ ...t, set: g.time, checked: g.time, uses: t.uses - Math.floor(days / 30) })).filter(t => t.uses > 0).slice(-MAX_TRAPS);
  // The island keeps its sites: what the wreck held is gone if he took it, but the new castaway
  // has found none of them yet, whatever the old one knew.
  g.sites = Sites.cleanSites(Object.fromEntries(Sites.KINDS.map(k => [k, { looted: prev.sites?.[k]?.looted === true }])));
  // Buildings weather like shelters and racks. A hut stands only where its shelter stands (sturdier, so
  // no second roll); a stone firepit simply remains; stored food ages at the pit's half rate over the gap
  // and what is past its life is spoiled; a planted crop ripens and, left long enough, rots where it grew.
  g.huts = (prev.huts || []).filter(h => g.shelters.includes(h));
  g.firepits = (prev.firepits || []).slice(-BUILDINGS.firepit.max);
  g.lookouts = (prev.lookouts || []).filter(() => rng() < keep).slice(-BUILDINGS.lookout.max);
  g.benches = (prev.benches || []).filter(() => rng() < keep).slice(-BUILDINGS.bench.max); // a workbench weathers like a lookout
  // A raft left on the shore weathers over the gap: sound lashings slacken, a battered hull gives up.
  g.raft = prev.raft && prev.raft.hull - Math.floor(days / 2) > 0 ? { x: prev.raft.x, y: prev.raft.y, hull: prev.raft.hull - Math.floor(days / 2) } : null;
  // A tamed dog outlives his castaway at the camp, if the gap is not too long: he waits there, wary
  // of the stranger (trust reset, following off), and must be won over again with food. A gap over
  // ninety days is too long: the old dog is gone, and a wild one may come to the new camp instead.
  { const pd = dogOf(prev);
    if (pd.state === "tamed" && pd.hp > 0 && days <= 90)
      g.dog = { ...pd, state: "taming", trust: 25, hunger: 60, hp: Math.max(6, pd.hp), injury: 0, following: false, x: prev.x, y: prev.y, seen: true, fedDay: 0, feeds: 0, goneAt: null };
  }
  g.stores = [];
  for (const t of prev.stores || []) {
    if (!(rng() < keep)) { camp.spoiled = Math.min(999, camp.spoiled + storedCount(t)); continue; }
    const food = {};
    for (const [k, list] of Object.entries(t.food || {})) for (const [n, stamp, at] of list) {
      const age = (at - stamp) + (g.time - at) * STORE_RATE;
      if (Items[k]?.life && age < Items[k].life.gone) (food[k] ||= []).push([n, stamp, at]);
      else camp.spoiled = Math.min(999, camp.spoiled + n);
    }
    g.stores.push({ x: t.x, y: t.y, food });
  }
  g.gardens = [];
  for (const t of prev.gardens || []) {
    if (!(rng() < keep)) continue;
    if (t.planted == null) g.gardens.push({ x: t.x, y: t.y, planted: null, done: null });
    else if (g.time <= t.done + OVERRIPE) g.gardens.push({ x: t.x, y: t.y, planted: t.planted, done: Math.min(t.done, g.time) });
    else { g.gardens.push({ x: t.x, y: t.y, planted: null, done: null }); camp.spoiled = Math.min(999, camp.spoiled + GARDEN_YIELD); }
  }
  const fell = old.length - g.shelters.length;
  if (fell) camp.loot.inv.wood = Math.min(99, (camp.loot.inv.wood || 0) + fell);
  g.camps = [...(prev.camps || []).map(c => ageCamp(c, gap)), ageCamp(camp, gap)].slice(-MAX_CAMPS);
  // Inherited skills: a quarter of the predecessor's top two, capped (inheritedSkills), on top of
  // whatever the new background already knows. The gift is recorded so the journal can name it.
  const gift = inheritedSkills(prev);
  for (const { skill, xp } of gift) g.xp[skill] = Math.max(g.xp[skill] || 0, xp);
  g.legacyGift = { who: prev.char?.name || "A castaway", skills: Object.fromEntries(gift.map(({ skill, xp }) => [skill, xp])),
    camp: { shelters: g.shelters.length, huts: g.huts.length, lookouts: g.lookouts.length, benches: g.benches.length,
      firepits: g.firepits.length, stores: g.stores.length, gardens: g.gardens.length, racks: g.racks.length,
      traps: g.traps.length, raftHull: g.raft?.hull || 0, dog: dogOf(g).state === "taming" } };
  return g;
}

export const foundCamps = s => (s.camps || []).filter(c => c.found);
