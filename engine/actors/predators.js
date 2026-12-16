// Night predators and boar fights: sign first, then encounters after dark;
// fire, shelter, a hut, a lookout and the dog all keep them off.
import { DOG, dogDist, dogHurt, dogOf, dogWith } from "./dog.js";
import { actorName, actorsOf, heroOf, isAlive } from "./actor.js";
import { crisisLoyalty } from "./conduct.js";
import Ch from "../character/character.js";
import Cd from "../character/conditions.js";
import { level, mods } from "../character/health.js";
import Mood from "../character/mood.js";
import { train } from "../character/skills.js";
import { dayNum, isNight } from "../core/clock.js";
import { MAX_LEVEL } from "../core/needs.js";
import { clamp, isInt } from "../core/util.js";
import { wx } from "../core/weather.js";
import { lookoutHere, tentInsAt } from "../items/buildings.js";
import { torchLit } from "../items/fire.js";
import { RAW } from "../items/food.js";
import { hasTool, useTool } from "../items/tools.js";
import { fireNear, hutCover, sheltered } from "../world/camp.js";
import { tile } from "../world/gen.js";

// Night predators (below, by boarOdds): sign is the day the warning tracks were found (0 = not yet), met whether one has
// closed in, last the tick of the latest encounter (the painter's eyes). A save from before predators has seen no sign.
// Party rules (C6): sign knowledge is SHARED party knowledge — whoever finds
// tracks warns the camp, and a later joiner is told; there is one hunter, so
// at most one encounter a tick however the party is spread (last === time
// blocks the rest, in fixed actor order). Position, fire, shelter, torch,
// raw food and the dog are per actor (this actor's view). Company deters:
// living actors within 2 tiles divide this actor's risk by sqrt(count), so
// three together face about 1.7x a lone hero's encounter chance a tick, not
// 3x, and split-up actors keep their own ground's risk.
export const emptyPredators = () => ({ sign: 0, met: false, last: null });

export const cleanPredators = (v, time) => ({
  sign: isInt(v?.sign) && v.sign > 0 ? Math.min(v.sign, dayNum(time)) : 0,
  met: v?.met === true,
  last: isInt(v?.last) && v.last >= 0 ? Math.min(v.last, time) : null
});

// A boar that has noticed you charges. You fight if that is the better bet, otherwise you run. Odds come from fighting, a spear, sneaking
// (quiet feet get you away), build and condition.
export const SNEAK_SHOT = 0.1;

export function boarOdds(s) {
  const m = mods(s), fit = 0.1 * s.injury + Cd.effects(s).penalty - Mood.modifiers(s).odds, sneak = Ch.levelOf(s.xp?.sneaking), fight = Ch.levelOf(s.xp?.fighting); // mood moves the fight and the flight alike
  return {
    fight: clamp(0.25 + 0.06 * fight + (dogWith(s) ? 0.05 : 0) + (hasTool(s, "spear") ? 0.2 : 0) + (hasTool(s, "bow") && s.inv?.arrows > 0 ? 0.15 : 0) + m.work + m.fight - fit, 0.05, 0.9), // a bow keeps it at arrow's length
    flee: clamp(0.45 + 0.04 * sneak + (dogWith(s) ? 0.03 : 0) + m.sneak + m.sense - fit, 0.1, 0.9)
  };
}

// ---- Night predators ----
// Something hunts after dark from day 3 on (the first two nights are his to learn the island). Each night tick away from a
// fire rolls once: forest and swamp are its ground, open ground is safer, a shelter (or the cave) cuts the chance by
// three quarters, and raw fish or meat in the pack draws it. A burning fire beside him blocks it outright, which is the
// counterplay the planner and the HUD point at. An encounter resolves like a boar charge (boarOdds: fight with fighting
// and a spear, or flee on sneaking), except a sleeper first gets one chance to wake and failing that is mauled asleep.
// Failure is injury, never direct damage: one night cannot kill a healthy castaway, only wounds left to bleed can.
export const PREDATORS = { fromDay: 3, rough: 0.04, calm: 0.01, shelter: 0.25, raw: 1.5, wake: 0.6 };

// The chance one night tick here brings an encounter, as things stand now (the planner and HUD ask at dusk, before dark).
export function predatorRisk(s, world) {
  if (dayNum(s.time) < PREDATORS.fromDay || fireNear(s)) return 0;
  const code = world ? tile(world, s.x, s.y) : null;
  let p = code === "F" || code === "M" ? PREDATORS.rough : PREDATORS.calm;
  if (hutCover(s)) p *= PREDATORS.shelter / 2.5; else if (sheltered(s, world)) p *= PREDATORS.shelter; // a hut's walls keep it further out than a lean-to
  if (sheltered(s, world)) p *= 1 - 0.1 * tentInsAt(s, s.x, s.y); // lined, daubed walls and a door flap smell less of sleeper
  if (torchLit(s)) p *= PREDATORS.shelter; // a carried flame is a small fire: it keeps them off, but not wholly
  if (lookoutHere(s)) p *= 0.5; // seen coming from the platform
  if (RAW.some(k => s.inv?.[k] > 0)) p *= PREDATORS.raw; // the smell of raw food carries
  if (dogWith(s) && dogDist(s) <= 2) p *= DOG.pred; // a dog on watch makes it think twice
  const company = actorsOf(s).filter(a => isAlive(a) && Math.abs(a.x - s.x) + Math.abs(a.y - s.y) <= 2).length;
  if (company > 1) p /= Math.sqrt(company); // more eyes, more noise: company deters (C6)
  return p * wx(s).pred; // fog hides it, a storm keeps it denned up

}

export const predatorsKnown = s => s.predators?.sign > 0 || s.predators?.met === true;

// One night tick's predator roll, appending any log lines to notes. The first at-risk night only shows the sign (tracks
// and a howl, once) and nothing closes in that night, so first contact is never unannounced.
export function predatorTick(s, mode, rng, world, notes) {
  if (!isNight(s.time) || s.hp <= 0 || s.over) return;
  // From a lookout the sign is spotted a night early: tracks seen on day 2, before anything hunts (day 3).
  if (dayNum(s.time) === PREDATORS.fromDay - 1 && (lookoutHere(s) || (dogWith(s) && dogDist(s) <= 2)) && !s.predators?.sign && !s.predators?.met) {
    s.predators = { ...emptyPredators(), ...s.predators, sign: dayNum(s.time) };
    notes.push(lookoutHere(s) ? "From the lookout you spot fresh tracks circling close below. Whatever hunts here, a fire would keep it away."
      : dogOf(s).name + " stiffens and growls at fresh tracks circling close. Whatever hunts here, a fire would keep it away.");
    return;
  }
  const p = predatorRisk(s, world);
  if (!p) return;
  s.predators = { ...emptyPredators(), ...s.predators };
  if (!s.predators.sign && !s.predators.met) {
    s.predators.sign = dayNum(s.time);
    notes.push((mode === "sleep" ? "You wake in the dark to fresh tracks circling close" : "In the dark you find fresh tracks circling close")
      + ", and something howls far off. Whatever hunts here, a fire would keep it away.");
    return;
  }
  if (s.predators.sign === dayNum(s.time) && !s.predators.met) return; // the sign's own night: warned, not yet hunted
  if (s.predators.last === s.time) return; // one hunter: it has already closed in this tick (C6)
  if (rng() >= p) return;
  s.predators.met = true; s.predators.last = s.time;
  // L3 crisis loyalty: a companion beside the target backs them when the
  // hero has earned it — better odds, same single roll, named in the log.
  const me = actorsOf(s).find(a => a.char === s.char);
  const backer = actorsOf(s).filter(a => isAlive(a) && a !== me
    && Math.abs(a.x - s.x) + Math.abs(a.y - s.y) <= 2)
    .sort((a, b) => crisisLoyalty(s, b) - crisisLoyalty(s, a))[0];
  const backing = backer ? crisisLoyalty(s, me === heroOf(s) ? backer : me) : 0;
  const mauled = line => { if (s.injury < MAX_LEVEL) s.injury = level(s.injury + 1 + mods(s).hurt); notes.push(line); };
  if (mode === "sleep" && rng() >= clamp(PREDATORS.wake + backing / 150 + mods(s).sense + Mood.modifiers(s).wake + Cd.effects(s).wake + (dogWith(s) && dogDist(s) <= 2 ? DOG.wake : 0), 0.35, 0.9)) { // rested and hopeful wake easier; feverish sleeps through it; the dog barks you awake
    mauled("Something lunges out of the dark and mauls you before you can wake. You drive it off, hurt.");
    notes.push(...dogHurt(s, rng, 0.5, "throwing himself at the predator"));
    return;
  }
  const odds = boarOdds(s);
  if (backing > 0) { odds.fight = clamp(odds.fight + backing / 200, 0.05, 0.92);
    odds.flee = clamp(odds.flee + backing / 250, 0.1, 0.92); }
  const enc = odds.fight > odds.flee ? "fight" : "flee", won = rng() < odds[enc];
  if (backing > 0) notes.push(actorName(backer) + " is beside "
    + (me === heroOf(s) ? "you" : actorName(me)) + " in the dark, without being asked.");
  const woke = mode === "sleep" ? "You wake to eyes in the dark. " : "Eyes shine in the dark, close. ";
  if (enc === "fight") { // a bow and an arrow if he has them, else a spear spent on the fight, win or lose
    if (hasTool(s, "bow") && s.inv.arrows > 0) { s.inv.arrows--; const note = useTool(s, "bow"); if (note) notes.push(note); }
    else { const note = useTool(s, "spear"); if (note) notes.push(note); }
  }
  if (won) notes.push(woke + (enc === "fight" ? "You stand your ground and drive the predator off." : "You slip away from the predator through the dark."));
  else mauled(woke + (enc === "fight" ? "You fight the predator off, but it hurts you first." : "You run from the predator, but it catches you and hurts you."));
  notes.push(...dogHurt(s, rng, won ? 0.15 : 0.45, "in the fight with the predator"));
  notes.push(...train(s, enc, won)); // fighting and fleeing train, as with a boar
}
