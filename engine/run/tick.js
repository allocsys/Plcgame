// Time: advancing one tick (needs, weather, fire, wetness, illness, predators,
// the dog, milestones and omens) and advancing several, collapse included.
import { ACT_LABEL, taskProgress } from "../planning/party.js";
import { actorName, actorView, actorsOf, aliveActors, companionNote, heroOf, isAlive } from "../actors/actor.js";
import { handleDeath } from "../actors/death.js";
import { recordParty } from "../actors/party-log.js";
import { expireRescue } from "../actors/rescue.js";
import { applyRelEvent, ensureRel } from "../actors/bond.js";
import { decayGrievance, exposureCheck } from "../actors/conduct.js";
import { dailyExtremes, expireCrisis } from "../actors/extremes.js";
import { rollArrival } from "../actors/gen.js";
import { dogTick } from "../actors/dog.js";
import { predatorTick } from "../actors/predators.js";
import Cd from "../character/conditions.js";
import { level, mods, sicken } from "../character/health.js";
import Mood from "../character/mood.js";
import { milestoneNotes, moodContext, omenNotes, thresholdKinds } from "../character/omens.js";
import { learn } from "../character/skills.js";
import { DAY_LEN, SEASONS, dayNum, daylight, isNight, seasonOf, seasonOfDay } from "../core/clock.js";
import { COLLAPSE_TICKS, DMG, LOW, MAX_LEVEL, MAX_NEED, RATE, REGEN_AT, REGEN_EVERY, WARM } from "../core/needs.js";
import { clamp, isInt, seeded } from "../core/util.js";
import { turnNote, weatherOf, weatherOfDay, wx } from "../core/weather.js";
import { FIRE_LEVELS, OVERRIPE, STORE_RATE, fireLevelAt, firepitAt } from "../items/buildings.js";
import { GARMENTS, SLOTS, WET, bedHere, clothes, overheating, restQuality } from "../items/clothing.js";
import { torchLit } from "../items/fire.js";
import { DRY_TICKS, PERISH, SMOKE_TICKS } from "../items/food.js";
import Items from "../items/items.js";
import { CAMP_RANGE } from "../planning/camp-sense.js";
import { coverKeeps, fireNear, hutCover, sheltered, stokeFire, wetChillShare } from "../world/camp.js";
import { tile } from "../world/gen.js";
import { SAIL_NOTE, shipToday } from "../world/ship.js";

// ---- Time ----
const level2 = (s, k, d) => { s[k] = level(s[k] + d); };

// Companion execution registers here (run/party.js): tick cannot import
// doAct (doAct advances time through tick), so the runner that completes
// companion tasks through doAct plugs in. Without it (tick alone, no world)
// companions get their personal tick only, as in C1.
let companionRunner = null;
export const registerCompanionRunner = runner => { companionRunner = runner; };

// Where the companions stood after each shared tick, for the view to play back
// (runPlan installs a sink for the length of a plan; null the rest of the time,
// so nothing is recorded or saved). Entry: [time, [[id, x, y], ...]].
let traceSink = null;
export const setTraceSink = sink => { traceSink = sink; };
// [id, x, y, act, label, progress]: the last three let playback show what each one is doing at that tick.
export const companionSpots = s => actorsOf(s).slice(1).filter(isAlive).map(a => [a.id, a.x, a.y,
  a.task?.act || null, a.task ? ACT_LABEL[a.task.act] || a.task.act : null, taskProgress(a, s.time)]);

// Advance one tick. mode is the hero's "move", "work" or "sleep". Returns
// notes about what just happened (low needs, damage, companion reports).
// Party (Companion C4): fixed actor order every tick — idle companions are
// assigned first (claims, stances), the hero's tick advances the shared
// clock and world once, each living companion gets a personal tick in the
// mode their task implies (sleep tasks sleep, travel moves, work works),
// then companions progress their tasks one tick. All rolls come from the
// passed rng in that order, so a seeded replay is deterministic wherever
// the actors stand. A lone hero is exactly the old tick.
export function tick(s, mode, rng = Math.random, world) {
  const root = Array.isArray(s.actors) && s.char === s.actors[0]?.char;
  const notes = [];
  if (root && companionRunner) companionRunner.beforeTick(s, world, rng, notes, mode);
  // Captured before the hero's tick (#179): if the hero dies on it, the
  // promoted companion is actors[0] by the time the loop runs, and slicing
  // then would skip their personal tick for that tick.
  const companions = actorsOf(s).slice(1);
  notes.push(...tickOne(s, mode, rng, world, false, heroOf(s)));
  for (const a of companions) if (isAlive(a) && !s.over) {
    const own = a.task?.act === "sleep" ? "sleep"
      : root && companionRunner ? companionRunner.modeFor(a, mode) : mode;
    // Death/aftermath notes arrive fully attributed in raw and skip the
    // per-companion prefix (#185); they were the tick's last notes anyway.
    const raw = [];
    notes.push(...tickOne(actorView(s, a), own, rng, world, true, a, raw).map(n => companionNote(a, n)), ...raw);
  }
  // Collapse (#179): advance() only watches the hero's energy, and the
  // planner's sleep thresholds cannot rescue an ordered job or a guard
  // stoking through the night. A companion who hits zero drops what they
  // were doing and sleeps it off where they stand, like the hero does.
  if (!s.over) for (const a of companions) {
    if (!isAlive(a) || a === heroOf(s) || a.energy > 0 || a.task?.act === "sleep") continue;
    notes.push(actorName(a) + " collapses from exhaustion.");
    a.task = { act: "sleep", reason: "collapsed", claim: null, x: a.x, y: a.y, item: null,
      phase: "work", left: COLLAPSE_TICKS + 1, total: COLLAPSE_TICKS + 1, wait: 0, trek: 0, at: s.time,
      until: s.time + 24, ordered: false, helpId: null, receive: false };
  }
  if (root && companionRunner && !s.over) companionRunner.afterTick(s, world, rng, notes);
  // Party upkeep (C3/L1): time together warms bond a little each day and
  // grievances cool slowly. Fixed actor order, no rolls.
  if (!s.over && aliveActors(s).length > 1) {
    const hero = heroOf(s);
    for (const a of aliveActors(s).slice(1)) {
      // Time together is time near the hero (#179): a tick spent across
      // the island is not a day beside the party, however the bond warms.
      if (Math.abs(a.x - hero.x) + Math.abs(a.y - hero.y) > CAMP_RANGE) continue;
      const rel = ensureRel(a, hero?.char);
      if (++rel.together % 24 === 0) applyRelEvent(a, "timeTogether");
    }
    decayGrievance(s);
  }
  // Daily hooks at the day boundary, in fixed order after the actors:
  // conduct exposure (charisma's mask may slip, C3/L1) and the storm-morning
  // arrival roll (C3b: a castaway washed ashore after a storm night). The
  // arrival roll derives from the world seed and day, like the weather, so
  // it never perturbs the act-roll stream; exposure uses the passed rng.
  if (root && !s.over && s.time > 0 && s.time % DAY_LEN === 0) {
    if (aliveActors(s).length > 1 && exposureCheck(s, rng).exposed)
      notes.push("Your companions have seen through the fine words: the mask slips, and it will not cover you again.");
    notes.push(...dailyExtremes(s, rng)); // L3: warnings, returns, subsided crises
    const yesterday = weatherOfDay(s.wseed, dayNum(s.time) - 1);
    if (["storm", "thunder"].includes(yesterday)) {
      const n = rollArrival(s, "ashore", seeded(((s.wseed || 1) * 2654435761 + dayNum(s.time) * 40503) >>> 0), world);
      if (n) notes.push(n.char.name + " has washed ashore after the storm and waits near camp, watching.");
    }
  }
  if (s.newcomer && s.time >= s.newcomer.leavesAt) {
    notes.push((s.newcomer.char?.name || "The newcomer") + " gives up waiting and moves on.");
    recordParty(s, "refuse", null, (s.newcomer.char?.name || "The newcomer") + " gave up waiting and moved on.");
    s.newcomer = null;
  }
  const boatGone = expireRescue(s); // C6: the rescue window is real time
  if (boatGone) notes.push(boatGone);
  if (root && !s.over) notes.push(...expireCrisis(s, rng)); // L3: an ignored warning lands
  if (root && traceSink) traceSink.push([s.time, companionSpots(s)]);
  return notes;
}

function tickOne(s, mode, rng, world, personalOnly, actor, rawNotes) {
  const notes = [], before = { hunger: s.hunger, thirst: s.thirst, warmth: s.warmth, energy: s.energy }, wasHot = overheating(s, world);
  const sky = weatherOf(s);
  if (!personalOnly) s.time++;
  const w = wx(s), turn = personalOnly ? null : turnNote(sky, weatherOf(s));
  if (turn) notes.push(turn);
  if (!personalOnly && s.time % DAY_LEN === 0 && shipToday(s)) notes.push(SAIL_NOTE);
  if (!personalOnly && s.time % DAY_LEN === 0 && seasonOfDay(dayNum(s.time)) !== seasonOfDay(dayNum(s.time) - 1)) notes.push(SEASONS[seasonOf(s)].turn);
  // Wind and rain eat open fires faster; a shelter on the fire's tile keeps it burning.
  if (!personalOnly && w.drain > 1) for (const f of s.fires || []) if (!(s.shelters || []).includes(f.x + "," + f.y)) f.until -= Math.floor((w.drain - 1) * FIRE_LEVELS[fireLevelAt(s, f.x, f.y)].drainShare); // walls blunt wind and rain; a chimney shrugs both off
  if (!personalOnly) s.fires = (s.fires || []).filter(f => f.until > s.time);
  // A carried torch burns down, and rain, storm or sleep put it out (a shelter keeps the rain off it).
  if (s.torchUntil > 0) {
    if (mode === "sleep") { s.torchUntil = 0; notes.push("Your torch goes out as you settle to sleep."); }
    else if (["rain", "storm", "thunder"].includes(weatherOf(s)) && !sheltered(s, world)) { s.torchUntil = 0; notes.push("The rain kills your torch."); }
    else if (s.torchUntil <= s.time) { s.torchUntil = 0; notes.push("Your torch burns out."); }
  }
  if (!personalOnly && mode !== "sleep" && stokeFire(s, true)) notes.push("The fire is burning low, so you add a log."); // companions stoke on their own orders (C4), not silently
  // Worn clothes wear out: a tick of wear awake, more at work and out in rain or a storm. At a quarter left they keep only
  // half the cold and rain out (clothes()), but they never fall apart to nothing; repair brings them back.
  if (mode !== "sleep") {
    const rate = 1 + (mode === "work" ? 1 : 0) + (!sheltered(s, world) ? (w.wet >= 14 ? 2 : w.wet >= 8 ? 1 : 0) : 0);
    for (const slot of SLOTS) {
      const k = s.worn?.[slot], g = GARMENTS[k];
      if (!g) continue;
      if (!isInt(s.wear?.[k])) s.wear = { ...s.wear, [k]: g.life };
      const before = s.wear[k];
      s.wear[k] = Math.max(0, before - rate);
      if (before > g.life / 4 && s.wear[k] <= g.life / 4) notes.push("Your " + g.name + " is wearing thin; it keeps only half the cold and rain out now.");
    }
  }
  // Food past its life rots away, oldest batches first; one note however much goes.
  const rotted = [];
  for (const k of PERISH) {
    const list = s.batches?.[k];
    if (!list?.length) continue;
    const keep = list.filter(b => s.time - b[1] < Items[k].life.gone / w.spoil), lost = list.reduce((n, b) => n + b[0], 0) - keep.reduce((n, b) => n + b[0], 0);
    if (lost) { s.batches[k] = keep; s.inv[k] = Math.max(0, s.inv[k] - lost); rotted.push(k); }
  }
  if (rotted.length) notes.push("Some of your " + rotted.map(k => k === "cooked" ? "cooked food" : k === "dried" ? "dried food" : k).join(" and ") + (rotted.length > 1 || rotted[0] === "berries" ? " have" : " has") + " rotted.");
  // Stored food ages at STORE_RATE: a batch's effective age is what it had when put in, plus half the
  // time since. Past its life (weather still counts) it rots in the pit, one note however much goes.
  if (!personalOnly && s.stores?.length) {
    let lost = false;
    for (const t of s.stores) for (const k of Object.keys(t.food || {})) {
      const keep = t.food[k].filter(b => (b[2] - b[1]) + (s.time - b[2]) * STORE_RATE < Items[k].life.gone / w.spoil);
      if (keep.length !== t.food[k].length) lost = true;
      if (keep.length) t.food[k] = keep; else delete t.food[k];
    }
    if (lost) notes.push("Some food in your storage pit has rotted.");
  }
  // Garden growth: rain and summer hurry it, a calm clear spell helps, cold, fog, storm and winter slow it. Ripe is
  // announced once; left OVERRIPE ticks past ripe the crop rots where it grew.
  if (!personalOnly && s.gardens?.length) {
    const rate = ({ rain: 1.5, drizzle: 1.4, clear: 1.15, calm: 1.25, heat: 0.8, overcast: 1, fog: 0.75, cold: 0.5, storm: 0.5, thunder: 0.5 }[weatherOf(s)] ?? 1) * SEASONS[seasonOf(s)].garden;
    for (const t of s.gardens) {
      if (t.planted == null) continue;
      if (s.time >= t.done + OVERRIPE) { t.planted = null; t.done = null; notes.push("The berries in your garden plot have rotted on the bush."); continue; }
      const was = s.time - 1 < t.done;
      if (s.time < t.done) t.done -= rate - 1;
      if (was && s.time >= t.done) notes.push("Berries are ripe in your garden plot.");
    }
  }
  // What hangs on a rack dries: done is when it will be ready, and each tick moves it by the weather's dry rate (rain and drizzle
  // pause it, heat and a calm spell hurry it, fog and cold slow it), sun on sand doubles the pace, and a fire beside the rack
  // smokes it three times as fast, rain or not.
  // Once ready it keeps for dried food's life, then rots on the rack.
  if (!personalOnly && s.drying?.length) {
    const sunny = ["clear", "calm", "heat"].includes(weatherOf(s));
    s.drying = s.drying.filter(d => {
      if (s.time >= d.done + Items.dried.life.gone / w.spoil) { notes.push("The dried " + d.kind + " on the rack has rotted."); return false; }
      const was = s.time - 1 < d.done; // not ready before this tick
      if (s.time < d.done) {
        const smokeFire = (s.fires || []).find(f => f.until > s.time && Math.abs(f.x - d.x) + Math.abs(f.y - d.y) <= 1);
        const rate = smokeFire ? DRY_TICKS / SMOKE_TICKS * (firepitAt(s, smokeFire.x, smokeFire.y) ? 1.5 : 1) : Math.min(2.5, w.dry * (sunny && world && tile(world, d.x, d.y) === "S" ? 2 : 1)); // a pit fire smokes half again as fast
        d.done -= rate - 1;
      }
      if (was && s.time >= d.done) notes.push("The " + d.kind + " on the rack has dried.");
      return true;
    });
  }
  const sleeping = mode === "sleep", ill = Cd.effects(s), had = Cd.labels(s), cover = sheltered(s, world), warm = fireNear(s), sick = ill.drain, m = mods(s), dress = clothes(s), hot = overheating(s, world), fx = Mood.modifiers(s), hurt0 = s.injury; // sick: the illness stage drain (conditions.js)
  s.hunger -= RATE.hunger * m.hunger * (sleeping ? 0.5 : fx.drain) * sick; // mood and effects bend the drain while awake, bounded in mood.js
  s.thirst -= RATE.thirst * m.thirst * (sleeping ? 0.5 : fx.drain) * sick * (hot ? 1.25 : 1) * (cover ? 1 + (w.thirst - 1) / 2 : w.thirst);
  s.energy += sleeping ? RATE.sleepEnergy * restQuality(s, world) * fx.rest * ill.rest * (cover ? 1 : w.rest) : -RATE.energy * m.tire * ill.tire * fx.drain * (mode === "move" ? 1.2 : 1) * (hot ? 1.2 : 1);
  let cold = WARM.night + (WARM.day - WARM.night) * daylight(s.time) + w.chill;
  if (cold < 0 && cover) cold *= coverKeeps(s, world); // hut walls keep twice the cold out; insulation keeps more (camp.js)
  if (cold < 0) cold *= m.cold * ill.cold * (1 - dress.warm); // clothes keep part of the cold out
  // Wet clothes pull heat away (a shelter keeps most of that off too); rain soaks you unless you are under cover or your clothes shed it, and fire, cover and clear air dry you.
  cold -= s.wet / WET.chill * wetChillShare(s, world);
  s.warmth += cold + (warm ? WARM.fire : torchLit(s) ? 1 : 0); // a torch is a little warmth in the hand
  if (w.wet && !cover) s.wet += w.wet * (1 - dress.rain);
  else s.wet -= warm ? WET.dryFire : cover ? WET.dryCover : WET.dryClear * w.dry;
  s.wet = clamp(s.wet, 0, MAX_NEED);
  for (const k of ["hunger", "thirst", "warmth", "energy"]) s[k] = clamp(s[k], 0, MAX_NEED);
  // Damage from empty needs and from untreated injury or illness.
  let dmg = (s.thirst <= 0 ? DMG.thirst : 0) + (s.hunger <= 0 ? DMG.hunger : 0) + (s.warmth <= 0 ? DMG.cold : 0)
    + (s.injury >= 2 ? DMG.bleed : 0) + (s.illness >= MAX_LEVEL ? DMG.sick : 0);
  if (dmg) { s.hp = Math.max(0, s.hp - dmg); }
  else if (s.hp < s.max - ill.maxHp && s.time % Math.round(REGEN_EVERY * m.heal * ill.heal) === 0 && s.injury === 0 && s.illness === 0 && s.hunger >= REGEN_AT && s.thirst >= REGEN_AT && s.warmth >= REGEN_AT) s.hp++;
  // Going without adds up. A wasted body cannot hold as much health.
  Cd.age(s, sleeping, m);
  s.hp = Math.min(s.hp, s.max - Cd.effects(s).maxHp);
  for (const label of Cd.labels(s)) if (!had.includes(label)) notes.push("You are " + label + ".");
  // Chills make you ill; the cold ground takes its toll on someone sleeping rough at night with no fire.
  if (s.warmth < LOW && rng() < 0.06 + (s.wet >= 50 ? WET.sick : 0)) sicken(s, "exposure");
  if (sleeping && !cover && !bedHere(s) && !warm && isNight(s.time) && rng() < 0.05) { sicken(s, "exposure"); notes.push("The cold ground chills you to the bone."); }
  // The illness itself, stage by stage (conditions.js ILLNESS): it sinks when he is cold, wet,
  // hungry, thirsty or working through it, and lifts with rest under cover (a hut best), warmth,
  // food and drink in him, and remedy care (tea, broth, herbs, medicine: s.sick.careUntil).
  // A stage holds at least a few ticks before it can sink further, so one bad hour never cascades.
  if (s.illness > 0 && s.hp > 0) {
    s.sick = Cd.cleanSick(s.sick, s.time, s.illness);
    const stage = Cd.illnessStage(s), care = s.sick.careUntil > s.time;
    if (!sleeping && stage.vomit && s.time - s.sick.lastVomit >= 6 && rng() < stage.vomit) {
      s.sick.lastVomit = s.time; s.thirst = clamp(s.thirst - 8, 0, MAX_NEED); s.hunger = clamp(s.hunger - 5, 0, MAX_NEED); s.energy = clamp(s.energy - 3, 0, MAX_NEED);
      notes.push("You are sick where you stand, and feel wrung out.");
    }
    const hardship = (s.warmth < 35 ? 1 : 0) + (s.wet >= 60 ? 1 : 0) + (s.hunger < LOW ? 1 : 0) + (s.thirst < LOW ? 1 : 0) + (!sleeping && mode === "work" && s.illness >= 2 ? 1 : 0);
    const resting = sleeping ? (hutCover(s) ? 2 : cover ? 1.6 : bedHere(s) || warm ? 1.1 : 0.4) : warm || cover ? 0.35 : 0.15;
    const fed = s.hunger >= 40 && s.thirst >= 40 && s.warmth >= 40 ? 1.3 : s.hunger < LOW || s.thirst < LOW ? 0.5 : 1;
    // Recovery is rest's work: sleeping, or awake only under remedy care by cover or fire.
    const recover = s.time > s.sick.changed ? [0, 0.09, 0.045, 0.018][s.illness] * resting * fed * (care ? 2.2 : 1) * (sleeping || care && (cover || warm) ? 1 : 0) : 0; // a stage just gained holds the tick
    const sink = s.illness < MAX_LEVEL && s.time - s.sick.changed >= 6 && hardship > 0 && !care
      ? 0.008 * hardship * (sleeping && cover ? 0.3 : 1) : 0;
    if (rng() < recover) {
      s.illness--; s.sick.changed = s.time;
      if (!s.illness) { s.sick = Cd.emptySick(); notes.push("The illness lifts. You feel yourself again."); }
      else notes.push("The illness eases: you are only " + Cd.illnessLabel(s) + " now.");
    } else if (rng() < sink) {
      sicken(s, s.sick.cause);
      notes.push("The illness deepens: you are " + Cd.illnessLabel(s) + " now. " + Cd.illnessStage(s).hint.replace(/^./, c => c.toUpperCase()) + ".");
    }
  }
  if (s.injury === 1 && s.energy >= 50 && s.hunger >= REGEN_AT && rng() < 0.04) level2(s, "injury", -1);
  predatorTick(s, mode, rng, world, notes); // per actor position (C4): after the tick's own damage, so a wound from tonight bleeds from the next tick
  if (!personalOnly) dogTick(s, mode, rng, world, notes); // the dog arrives, hungers, heals, leaves, or trots after you
  // Lightning in a thunderstorm: a small chance a tick in the open, twice on high ground; cover is safe. Injury, never death outright.
  if (w.bolt > 0 && !cover && s.hp > 0 && !s.over && rng() < w.bolt * (world && ["R", "H"].includes(tile(world, s.x, s.y)) ? 2 : 1)) {
    if (s.injury < MAX_LEVEL) s.injury = level(s.injury + 1);
    notes.push("Lightning strikes close enough to throw you down, stunned and hurt.");
  }
  if (hot && !wasHot) notes.push("You are overheating in these heavy clothes.");
  // Mood drifts toward its target and effects run out (mood.js); a fresh injury leaves him sore, and a
  // storm night in the open leaves him homesick. Gain and expiry lines only, never the drift itself.
  if (s.hp > 0) {
    if (s.injury > hurt0) notes.push(...Mood.grant(s, "sore"));
    if (sleeping && !cover && isNight(s.time) && ["storm", "thunder"].includes(weatherOf(s))) notes.push(...Mood.grant(s, "homesick"), ...Mood.grant(s, "chilled"));
    notes.push(...Mood.age(s, moodContext(s, world)));
    notes.push(...omenNotes(s, mode, world)); // a rare sign while awake (dreams.js), seeded, days apart
    if (!personalOnly) notes.push(...milestoneNotes(s, thresholdKinds(s))); // milestones are the party's; day thresholds land here, mid-plan if need be
  }
  for (const [k, label] of [["hunger", "You are starving."], ["thirst", "You are parched."], ["warmth", "You are freezing."], ["energy", "You can barely stay awake."]])
    if (before[k] >= LOW && s[k] < LOW) notes.push(label);
  for (const k of ["hunger", "thirst"]) if (before[k] >= LOW / 2 && s[k] < LOW / 2) { const l = learn(s, k); if (l) notes.push(l); }
  if (s.hp <= 0 && actor) {
    // Death and takeover in one place (C6): grave, grief, conduct blame,
    // promotion, game over only when nobody is left.
    const cause = s.thirst <= 0 ? "died of thirst" : s.warmth <= 0 ? "froze to death" : s.hunger <= 0 ? "starved" : s.injury >= 2 ? "bled out" : "died of illness";
    (rawNotes || notes).push(...handleDeath(s, actor, cause));
  }
  return notes;
}

// Advance n ticks. Exhaustion makes you collapse and sleep rough for a few ticks. Returns notes.
export function advance(s, n, mode, rng = Math.random, world) {
  const notes = [];
  for (let i = 0; i < n && !s.over; i++) {
    notes.push(...tick(s, mode, rng, world));
    if (!s.over && s.energy <= 0 && mode !== "sleep") {
      notes.push("You collapse from exhaustion.");
      const l = learn(s, "energy"); if (l) notes.push(l);
      for (let j = 0; j < COLLAPSE_TICKS && !s.over; j++) notes.push(...tick(s, "sleep", rng, world));
    }
  }
  return notes;
}
