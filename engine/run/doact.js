// Executing one act: perform() rolls and applies it through actions.js; doAct()
// wraps it with accidents, mood, training, dreams and milestones.
import { aliveActors, heroOf } from "../actors/actor.js";
import { applyRelEvent } from "../actors/bond.js";
import { recordConduct } from "../actors/conduct.js";
import { dogTamed } from "../actors/dog.js";
import Cd from "../character/conditions.js";
import { mods } from "../character/health.js";
import Mood from "../character/mood.js";
import { dreamNotes, milestoneNotes } from "../character/omens.js";
import { train } from "../character/skills.js";
import { MAX_LEVEL, RATE } from "../core/needs.js";
import { restQuality } from "../items/clothing.js";
import { ACTS, WORKY } from "./acts.js";
import { CRIT, chance, plenty, ticksFor } from "./conditions.js";
import { env } from "./prereq.js";
import { advance } from "./tick.js";
import { fireNear } from "../world/camp.js";
import { SPENT_MSG, spent, take } from "../world/depletion.js";
import { nearTile, tile } from "../world/gen.js";
import { seenSite } from "../world/kinds.js";
import Sites from "../world/sites.js";

export function doAct(s, world, act, rng = Math.random, opts = {}) {
  const t0 = s.time, hurt0 = s.injury, was = { dog: dogTamed(s), raft: !!s.raft, site: Sites.KINDS.some(k => seenSite(s, k)) };
  const ev = perform(s, world, act, rng, opts);
  const risk = WORKY.includes(act) && s.time > t0 && !s.over ? Cd.effects(s).accident : 0;
  if (risk && rng() < risk - mods(s).sense && s.injury < MAX_LEVEL) { s.injury++; ev.notes.push("Your hands are clumsy with tiredness and you hurt yourself."); }
  // What the act leaves him feeling (mood.js): a good sleep under cover rests him, bare ground leaves
  // him sore, time by a fire warms him, a fresh injury makes him sore. Notes join the act's own.
  if (ev.ok && act === "sleep") {
    s.lastRest = restQuality(s, world);
    if (s.lastRest >= 1) ev.notes.push(...Mood.grant(s, "rested"));
    else if (s.lastRest <= RATE.sleepRough) ev.notes.push(...Mood.grant(s, "sore"));
    if (fireNear(s)) ev.notes.push(...Mood.grant(s, "warmed"));
  }
  if (ev.ok && act === "wait" && fireNear(s)) ev.notes.push(...Mood.grant(s, "warmed")); // resting by the fire
  // Party meals (C3/M5): the hero eating or drinking beside companions is a
  // shared meal when nobody is going short; eating first while a companion
  // beside them is hungry, under hero-first rationing, is conduct they judge
  // (necessity — the hero worse off — costs nothing, conduct.js).
  if (ev.ok && (act === "eat" || act === "drink") && Array.isArray(s.actors) && s.char === heroOf(s)?.char) {
    const need = act === "eat" ? "hunger" : "thirst";
    for (const c of aliveActors(s).slice(1)) {
      if (Math.abs(c.x - s.x) + Math.abs(c.y - s.y) > 2) continue;
      if (s.ration === "heroFirst" && c[need] < 40)
        recordConduct(s, "feedSelfFirst", { companion: c, heroNeed: s[need], compNeed: c[need] });
      else if (c[need] >= 40) applyRelEvent(c, "sharedMeal", 0.5);
    }
  }
  if (ev.ok && act === "sleep") ev.notes.push(...dreamNotes(s, world)); // one dream a day, on waking; a nightmare can cancel the rested feeling
  if (s.injury > hurt0 && !ev.notes.some(n => /sore/.test(n))) ev.notes.push(...Mood.grant(s, "sore"));
  // Firsts land as the act finishes: a fire or signal lit (seen by a ship or not), a shelter
  // or hut raised, a raft part made, the raft assembled (not mended), the dog won over.
  // Tick already marked the day thresholds; a place found marked itself in discover().
  if (ev.ok) ev.notes.push(...milestoneNotes(s, [
    ...(act === "fire" ? ["fire"] : []), ...(act === "shelter" ? ["shelter"] : []), ...(act === "hut" ? ["hut"] : []),
    ...(act === "signal" || act === "flash" ? ["signal"] : []), ...(act === "make" && opts.item === "raftpart" ? ["raftpart"] : []),
    ...(act === "raft" && !was.raft && s.raft ? ["raft"] : []), ...(!was.dog && dogTamed(s) ? ["dog"] : []),
    ...(!was.site && Sites.KINDS.some(k => seenSite(s, k)) ? ["site"] : []) // spotted from a lookout (climb); walking finds mark themselves in discover()
  ]));
  if (s.time > t0 && !(s.over && !s.escaped)) { ev.gains = train(s, act, ev.ok); if (ev.enc) ev.gains.push(...train(s, ev.enc, ev.won)); }
  return ev;
}

// Do one non-walking act. Mutates state, rolls with rng. Returns { act, ok, msg, notes }.
// opts.item names the food to eat (otherwise the best one in the pack).
function perform(s, world, act, rng, opts) {
  const a = ACTS[act], code = tile(world, s.x, s.y), r = (ok, msg, notes = []) => ({ act, ok, msg, notes });
  if (!a || act === "goto") return r(false, "Unknown action.");
  if (s.over) return r(false, "");
  const forest = code === "F", water = nearTile(world, s.x, s.y, "W"), inv = s.inv;
  // The roll itself carries the luck: the best slice of a success is a stroke of luck (+1 haul, a tick saved on a long job), the worst
  // slice of a failure a mishap (a tick lost). No extra random numbers are drawn.
  if (spent(s, act, s.x, s.y)) return r(false, SPENT_MSG[act]);
  let luck = 0;
  const roll = () => {
    const p = chance(s, act, world, opts), u = rng(), ok = u < p;
    luck = ok ? (u < p * CRIT ? 1 : 0) : u > 1 - (1 - p) * CRIT ? -1 : 0;
    return ok;
  };
  const spend = () => { const t = ticksFor(s, act, world); return advance(s, t + (luck < 0 ? 1 : luck > 0 && t >= 3 ? -1 : 0), "work", rng, world); };
  const fate = ok => ok ? (luck > 0 ? " A stroke of luck." : "") : luck < 0 ? " Bad luck." : "";
  const f = plenty(s, act, world), bonus = () => luck > 0 ? 1 : 0;
  const c = { s, world, rng, opts, a, code, r, forest, water, inv, roll, spend, fate, f, bonus, act };
  const out = ACTS[a.runAs || act].run(c, env());
  if (out.ok) take(s, act);
  return out;
}
