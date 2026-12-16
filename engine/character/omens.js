// Dreams, omens and milestones: the facts this engine feeds dreams.js/mood.js
// (weather, cover, discoveries, predator sign, ship days) and applying their notes.
import { dogDist, dogOf, dogTamed } from "../actors/dog.js";
import { PREDATORS, emptyPredators, predatorRisk, predatorsKnown } from "../actors/predators.js";
import Dreams from "./dreams.js";
import { mods } from "./health.js";
import Mood from "./mood.js";
import { DAY_LEN, dayNum, seasonOf } from "../core/clock.js";
import { clamp, isInt, seeded } from "../core/util.js";
import { WEATHER, WEATHER_DAILY, weatherOf, weatherOfDay } from "../core/weather.js";
import { hutHere } from "../items/buildings.js";
import { bedHere } from "../items/clothing.js";
import { RAFT_PARTS } from "../items/raft.js";
import { foundCamps } from "../save/legacy.js";
import { fireNear, sheltered } from "../world/camp.js";
import { nearTile, tile } from "../world/gen.js";
import { seenSite } from "../world/kinds.js";
import { nextShipIn } from "../world/ship.js";
import Sites from "../world/sites.js";

// What mood.js needs to know about the world, in one place: weather, cover, discoveries, signal
// progress, how the last sleep went, and willpower (grit damps the bad drivers).
// Party facts for morale (M1): living party size, this actor's bond and
// grievance (the hero reads the companions' average), losses, shared meals
// and perceived conduct. A lone hero gets party 1 and no bond, so mood.js
// adds no party drivers and lone play is unchanged.
const partyFacts = s => {
  const actors = Array.isArray(s.actors) ? s.actors : [s];
  const alive = actors.filter(a => a.hp > 0), losses = actors.filter(a => a.hp <= 0).length;
  const isHero = !actors[0] || s.char === actors[0].char;
  const rels = (isHero ? alive.slice(1) : [actors.find(a => a.char === s.char) || s]).map(a => a.rel).filter(r => r && Number.isFinite(r.bond));
  const avg = k => rels.length ? rels.reduce((n, r) => n + (r[k] || 0), 0) / rels.length : undefined;
  return { party: Math.max(1, alive.length), losses, bond: alive.length > 1 ? avg("bond") : undefined,
    grievance: alive.length > 1 ? avg("grievance") : undefined,
    sharedMeal: rels.some(r => r.meals > 0) || undefined,
    conduct: alive.length > 1 && s.conduct ? clamp((s.conduct.score ?? 50) + (s.conduct.masked || 0), 0, 100) : undefined };
};
export const moodContext = (s, world) => ({ ...partyFacts(s), weather: weatherOf(s), sheltered: sheltered(s, world), hut: hutHere(s), bed: bedHere(s), fire: fireNear(s),
  discoveries: Sites.KINDS.filter(k => seenSite(s, k)).length + foundCamps(s).length, signals: (s.signalDays || []).length,
  raft: s.raft ? 1 : Math.min(1, (s.inv?.raftpart || 0) / RAFT_PARTS),
  dog: dogTamed(s) && (dogOf(s).following || dogDist(s) <= 1), dogName: dogOf(s).name,
  restQ: Number.isFinite(s.lastRest) ? s.lastRest : undefined, grit: mods(s).grit });

// ---- Dreams, omens, milestones (brainstorm 4; tables and selection in dreams.js) ----
// The standing facts a milestone can be read off, for the clock thresholds and the silent
// old-save backfill in cleanState. Day thresholds read off the clock; winter is the first
// winter season (from day 91, then every 120).
export function milestoneFacts(s, world) {
  const day = dayNum(s.time);
  return {
    fire: (s.fires || []).some(f => f.until > s.time) || (s.signalDays || []).length > 0,
    shelter: (s.shelters || []).length > 0,
    hut: (s.huts || []).length > 0,
    dog: dogTamed(s),
    site: Sites.KINDS.some(k => seenSite(s, k)),
    signal: (s.signalDays || []).length > 0,
    raftpart: (s.inv?.raftpart || 0) > 0 || !!s.raft,
    raft: !!s.raft,
    day7: day >= 7, day30: day >= 30, day100: day >= 100,
    winter: seasonOf(s) === "winter"
  };
}

const bumpMood = (s, n) => { if (n) s.mood = clamp(Mood.moodOf(s) + n, 0, 100); };

// Mark the named milestones (the transitions the caller just saw: an act finished, a place
// found, a day threshold crossed in tick) and apply their morale: a bounded mood lift and an
// effect through Mood.grant (opposites and the cap still apply). Returns log notes. Standing
// facts alone never award: an inherited hut or a camp found standing is not his first, and an
// old save's proven firsts are backfilled silently in cleanState. Never for the dead or the
// rescued: the tale is over, and a threshold crossed dying is not a morale event.
export function milestoneNotes(s, kinds) {
  if (s.over || s.hp <= 0) return [];
  const notes = [];
  for (const kind of kinds) {
    const r = Dreams.award(s, kind, dayNum(s.time));
    if (!r) continue;
    bumpMood(s, r.mood);
    notes.push(r.line, ...(r.effect ? Mood.grant(s, r.effect, r.effectDur) : []));
  }
  return notes;
}

// The clock thresholds tick watches: a week, a month, a hundred days, the first winter day.
export const thresholdKinds = s => { const f = milestoneFacts(s); return ["day7", "day30", "day100", "winter"].filter(k => f[k]); };

// The dream on waking from a sleep, once a day: seeded from the world and the wake day, so
// the same night always dreams the same and no turn dice are spent. State bends the weights
// (dreams.js); a prophetic dream hints at the true tomorrow with intuition-bound reliability.
export function dreamNotes(s, world) {
  const day = dayNum(s.time), om = s.omens = Dreams.omensOf(s, day);
  if (s.over || s.hp <= 0 || om.dreamDay === day) return [];
  const dog = dogOf(s), recent = Dreams.milestoneList(s).some(m => ["site", "signal"].includes(m.kind) && day - m.day <= 2)
    || (s.signalDays || []).some(d => day - d <= 1);
  const rng = seeded((isInt(s.wseed) ? s.wseed : 1) * 6151 + day * 31337 + 11);
  const dream = Dreams.pickDream({ mood: Mood.moodOf(s), hunger: s.hunger, thirst: s.thirst, illness: s.illness, injury: s.injury,
    dog: dog.state, dogName: dog.name, season: seasonOf(s), homesick: Mood.has(s, "homesick"), lonely: Mood.has(s, "lonely"),
    recentDiscovery: recent, signals: (s.signalDays || []).length, predatorKnown: predatorsKnown(s), intuition: s.char?.intuition }, rng);
  om.dreamDay = day; om.dreamKind = dream.kind;
  let line = dream.line;
  if (dream.kind === "omen") {
    const tomorrow = weatherOfDay(s.wseed, day + 1);
    line = Dreams.prophecy({ intuition: s.char?.intuition, weatherCode: tomorrow, weatherName: WEATHER[tomorrow].name,
      foul: ["rain", "storm", "thunder", "cold", "fog", "heat"].includes(tomorrow),
      shipIn: (() => { const n = nextShipIn(s.wseed, day + 1, 1); return n == null ? null : n + 1; })(),
      predator: day >= PREDATORS.fromDay - 1 && predatorRisk({ ...s, fires: [], torchUntil: 0 }, world) > 0,
      weatherNames: WEATHER_DAILY.map(k => WEATHER[k].name) }, rng).text;
  }
  bumpMood(s, dream.mood);
  if (dream.clear) s.effects = (s.effects || []).filter(e => e.kind !== dream.clear);
  return [line, ...(dream.effect ? Mood.grant(s, dream.effect, dream.effectDur || undefined) : [])].filter(Boolean);
}

// A rare omen while awake, seeded from the world and the tick (no turn dice spent), at most
// one in three days and none on day 1. Strange tracks feed the one predator-sign state: they
// warn a day early like the lookout's, and that night nothing closes in (predatorTick).
const OMEN_P = 0.008, OMEN_GAP = 3;

export function omenNotes(s, mode, world) {
  const day = dayNum(s.time), om = s.omens = Dreams.omensOf(s, day);
  if (mode === "sleep" || s.over || s.hp <= 0 || day < 2 || day - om.omenDay < OMEN_GAP) return [];
  if (seeded((isInt(s.wseed) ? s.wseed : 1) * 97 + s.time * 131 + 17)() >= OMEN_P) return [];
  const code = world ? tile(world, s.x, s.y) : null, tomorrow = weatherOfDay(s.wseed, day + 1);
  const omen = Dreams.pickOmen({ hour: s.time % DAY_LEN, weather: weatherOf(s), code,
    nearWater: code === "S" || (world ? nearTile(world, s.x, s.y, "W") : false),
    signKnown: predatorsKnown(s), shipSoon: (nextShipIn(s.wseed, day, 1) ?? 99) <= 1,
    tomorrowFoul: ["rain", "storm", "thunder", "cold", "fog", "heat"].includes(tomorrow) },
    seeded((isInt(s.wseed) ? s.wseed : 1) * 271 + s.time * 17 + 3));
  if (!omen) return [];
  om.omenDay = day; om.omenKind = omen.kind;
  if (omen.sky) om.skyUntil = s.time + DAY_LEN;
  if (omen.sign && !predatorsKnown(s)) s.predators = { ...emptyPredators(), ...s.predators, sign: day };
  bumpMood(s, omen.mood);
  return [omen.line, ...(omen.effect ? Mood.grant(s, omen.effect, omen.effectDur || undefined) : [])];
}
