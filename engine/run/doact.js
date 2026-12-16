// Executing one act: perform() rolls and applies it through actions.js; doAct()
// wraps it with accidents, mood, training, dreams and milestones.
import { actorName, aliveActors, heroOf } from "../actors/actor.js";
import { applyRelEvent } from "../actors/bond.js";
import { applyRation } from "../actors/conduct.js";
import { rollArrival } from "../actors/gen.js";
import { dogTamed } from "../actors/dog.js";
import Cd from "../character/conditions.js";
import { mods } from "../character/health.js";
import Mood from "../character/mood.js";
import { dreamNotes, milestoneNotes } from "../character/omens.js";
import { train } from "../character/skills.js";
import { MAX_LEVEL, RATE } from "../core/needs.js";
import { restQuality } from "../items/clothing.js";
import Items from "../items/items.js";
import { moveItem } from "../planning/party.js";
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
  const actor = Array.isArray(s.actors) ? s.actors.find(a => a.char === s.char) : null;
  const hero = heroOf(s);
  // Visible AI + claims (C4): the hero's current step is their task while it
  // runs, claimed so companions coordinate around it instead of duplicating.
  if (actor && actor === hero && !opts.noAdvance)
    actor.task = { act, reason: opts.reason || "ordered", claim: ["fish","hunt","forage","chop","gather","dig"].includes(act)
        ? act + ":" + s.x + "," + s.y : ["fire","shelter","bed","rack","bench","storage","firepit","hearth","hut","expand","insulate","garden","lookout"].includes(act)
        ? "build:" + act : null,
      x: s.x, y: s.y, item: opts.item || null, phase: "work", left: 1, wait: 0,
      at: s.time, until: s.time + 24, ordered: false, helpId: null };
  const ready = Object.keys(Items).filter(k => Items[k].eat && !Items[k].eat.cooksTo);
  const pool = act === "eat" ? ready.reduce((n, k) => n + (s.inv?.[k] || 0), 0) : 0; // ready portions before the meal, for rationing
  const packBefore = act === "eat" && actor
    ? Object.fromEntries(ready.map(k => [k, actor.inv?.[k] || 0])) : null;
  // Needs as they stand before the meal (#175): rationing justification is
  // judged on who was worst off when the hero ate or drank, not on the
  // hero's refilled need afterwards.
  const preNeed = (act === "eat" || act === "drink") && hero
    ? { heroNeed: hero[act === "eat" ? "hunger" : "thirst"],
        compNeeds: Object.fromEntries(aliveActors(s).slice(1)
          .map(c => [c.id, c[act === "eat" ? "hunger" : "thirst"]])) }
    : null;
  const ev = perform(s, world, act, rng, opts);
  if (actor && actor === hero && actor.task && !opts.noAdvance) { actor.task.claim = null; actor.task.left = 0; }
  const risk = WORKY.includes(act) && (s.time > t0 || opts.noAdvance) && !s.over ? Cd.effects(s).accident : 0;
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
  // Party meals (C3/M5, applied C4): eating or drinking beside the party is
  // a shared meal. The ration policy shares the ready portions out
  // (shareOut via applyRation: relation, conduct and ignoring included) and
  // surplus portions actually move to the companions beside the eater.
  // Eating first while a companion beside them is hungry, under hero-first
  // rationing, is conduct they judge (necessity costs nothing, conduct.js).
  if (ev.ok && (act === "eat" || act === "drink") && actor && aliveActors(s).length > 1) {
    const need = act === "eat" ? "hunger" : "thirst";
    // The share that moves is the food that was eaten (#179), not the first
    // edible in Items order; only when none of it is left does another
    // ready portion stand in, so a share never vanishes over variety.
    const eaten = packBefore ? ready.find(k => (actor.inv?.[k] || 0) < packBefore[k]) : null;
    const shareFood = () => eaten && actor.inv[eaten] > 0 ? eaten
      : ready.find(k => actor.inv[k] > 0);
    const near = aliveActors(s).filter(c => c !== actor && Math.abs(c.x - actor.x) + Math.abs(c.y - actor.y) <= 2);
    if (near.length && actor === hero) {
      // The pool is what exists to share (#179): inflating it to cover
      // everyone applied relation/conduct effects for food that was never
      // there to move. A drink is shared from the source, so it still
      // counts a portion each.
      const { shares, ignored } = applyRation(s, act === "eat" ? pool : near.length + 1, need, rng, { ateFirst: true, ...preNeed });
      if (act === "eat") for (const c of near) {
        let share = shares.find(x => x.id === c.id)?.share || 0;
        if (ignored.includes(c.id)) share++; // they take more than their share
        const food = shareFood();
        if (share > 0 && food && moveItem(actor, c, food, share))
          ev.notes.push(actorName(c) + " takes their share (" + share + " " + food + ").");
      }
    } else if (near.length) {
      applyRelEvent(actor, "sharedMeal", 0.5);
      if (act === "eat" && pool > near.length) for (const c of near) {
        const food = shareFood();
        if (food && moveItem(actor, c, food, 1)) ev.notes.push(actorName(actor) + " shares " + food + " with " + actorName(c) + ".");
      }
    }
  }
  // Arrival hook (C3b/C4): searching the wreck or cave may turn up a survivor.
  if (ev.ok && act === "search" && world) {
    const site = Sites.siteAt(world, s.x, s.y);
    if (site && ["wreck", "cave"].includes(site.kind)) {
      const n = rollArrival(s, site.kind, rng, world);
      if (n) ev.notes.push(n.char.name + " is here — " + (site.kind === "wreck" ? "another survivor of the wreck" : "a hermit in the cave") + ", watching to see what you do.");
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
  if ((s.time > t0 || opts.noAdvance) && !(s.over && !s.escaped)) { ev.gains = train(s, act, ev.ok); if (ev.enc) ev.gains.push(...train(s, ev.enc, ev.won)); }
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
  // noAdvance: a companion task already spent its ticks one per shared tick
  // (run/party.js); the act resolves now without moving the clock again.
  const spend = () => { if (opts.noAdvance) return []; const t = ticksFor(s, act, world); return advance(s, t + (luck < 0 ? 1 : luck > 0 && t >= 3 ? -1 : 0), "work", rng, world); };
  const fate = ok => ok ? (luck > 0 ? " A stroke of luck." : "") : luck < 0 ? " Bad luck." : "";
  const f = plenty(s, act, world), bonus = () => luck > 0 ? 1 : 0;
  const c = { s, world, rng, opts, a, code, r, forest, water, inv, roll, spend, fate, f, bonus, act };
  const out = ACTS[a.runAs || act].run(c, env());
  if (out.ok) take(s, act);
  return out;
}
