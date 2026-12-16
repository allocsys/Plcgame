// Rescue with a party (plan.md Companion C6, Risks: leaving behind): the
// third seen signal does not end a party game on the spot. A boat comes to
// the signal point with limited room and a limited window; who boards is a
// real choice — board now and leave someone, gather first and risk the
// window, wave the boat off and light another signal, or send companions
// and stay yourself. Leaving living companions behind costs conduct, bond
// and grievance (conduct.js leftBehind); sending them while you stay is
// rescueCompanion. The ending (story/events.js endText) reads fate/death
// off the actors, so it names who boarded, stayed and died.
// A lone hero never sees any of this: their third signal rescues at once,
// exactly as before. The raft ending (M2) shares the boarding facts below;
// its departure choice, consent and voyage live in actors/voyage.js.
import { isInt } from "../core/util.js";
import { actorName, aliveActors, heroOf } from "./actor.js";
import { applyRelEvent, refusesToLeave } from "./bond.js";
import { recordConduct } from "./conduct.js";
import { dogDist, dogOf } from "./dog.js";
import { recordParty } from "./party-log.js";
import { raftCapacity } from "../items/raft.js";

// Tuning (starting values): the boat waits half a day; it usually has room
// for all but one, sometimes for everyone — waiting for a bigger boat is
// the gamble. Boarding reach is the signal tile and its neighbours.
export const RESCUE = { waitTicks: 12, fullChance: 0.35, gather: 2 };

export function cleanRescue(v, time = 0) {
  if (!v || typeof v !== "object") return null;
  if (!isInt(v.until) || v.until <= time || !isInt(v.x) || !isInt(v.y)) return null;
  return { until: v.until, room: isInt(v.room) ? Math.min(3, Math.max(1, v.room)) : 1,
    x: v.x, y: v.y, via: v.via === "flash" ? "flash" : "signal" };
}

// The third signal is seen with a party alive: open the window instead of
// ending the game. One seeded roll for the boat's room (party only, so the
// lone-hero rng stream and golden hashes are untouched).
export function openRescue(s, via, x, y, rng) {
  const alive = aliveActors(s);
  if (alive.length < 2 || s.over) return null;
  const room = alive.length - 1 + (typeof rng === "function" && rng() < RESCUE.fullChance ? 1 : 0);
  s.rescue = { until: s.time + RESCUE.waitTicks, room, x, y, via };
  recordParty(s, "rescue", null, "A boat came for the signal, with room for " + room + ".");
  return s.rescue;
}

export const rescueCandidates = s => !s?.rescue ? [] : aliveActors(s).map(a => ({
  id: a.id, name: actorName(a), hero: a === heroOf(s),
  dist: Math.abs(a.x - s.rescue.x) + Math.abs(a.y - s.rescue.y),
  here: Math.abs(a.x - s.rescue.x) + Math.abs(a.y - s.rescue.y) <= RESCUE.gather
}));

// Board the chosen actors (ids). Everyone boarding must be at the signal
// point and fit the room. Hero boards: the game ends rescued, whoever is
// left is left behind. Hero stays: the boarded are rescued (fate), the
// game goes on, and another signal will be needed for the rest.
export function boardRescue(s, ids) {
  const fail = msg => ({ ok: false, msg, notes: [], boarded: [], left: [] });
  if (!s?.rescue || s.over) return fail("No boat is waiting.");
  if (s.time >= s.rescue.until) return fail("The boat has gone.");
  const alive = aliveActors(s), hero = heroOf(s);
  const wanted = [...new Set(Array.isArray(ids) ? ids : [])];
  const boarded = alive.filter(a => wanted.includes(a.id));
  if (!boarded.length || boarded.length !== wanted.length) return fail("Choose who boards.");
  if (boarded.length > s.rescue.room) return fail("The boat has room for " + s.rescue.room + ".");
  const away = boarded.filter(a => Math.abs(a.x - s.rescue.x) + Math.abs(a.y - s.rescue.y) > RESCUE.gather);
  if (away.length) return fail(actorName(away[0]) + " is not at the signal point yet.");
  const left = alive.filter(a => !boarded.includes(a));
  const heroBoarded = boarded.includes(hero), notes = [];
  const dog = dogOf(s);
  const dogBoards = heroBoarded && dog.state === "tamed" && dog.hp > 0
    && dogDist({ ...s, x: s.rescue.x, y: s.rescue.y }) <= RESCUE.gather;
  if (heroBoarded && left.length) {
    recordConduct(s, "leftBehind", { targets: left });
    for (const a of left) if (refusesToLeave(a)) {
      applyRelEvent(a, "leftBehind", 0.5); // devoted: being left is a second wound
      notes.push(actorName(a) + " has to be held back from the boat.");
    }
  }
  if (!heroBoarded && boarded.length)
    recordConduct(s, "rescueCompanion", { targets: left.filter(a => a !== hero) });
  for (const a of boarded) {
    a.fate = "rescued"; a.fateAt = s.time; a.task = null; a.order = null; a.queue = [];
    recordParty(s, "boarded", a, actorName(a) + " boarded the rescue boat.");
  }
  for (const a of left)
    recordParty(s, heroBoarded ? "left" : "rescue", a,
      actorName(a) + (heroBoarded ? " was left behind on the island." : " stayed on the island."));
  if (dogBoards) recordParty(s, "boarded", null, dog.name + " scrambled aboard too.");
  const via = s.rescue.via;
  s.rescue = null;
  if (heroBoarded) {
    s.escaped = s.over = true; s.cause = "rescued";
    s.ending = { via, dog: !!dogBoards };
    notes.push("The boat pulls away from the island" + (left.length
      ? ", and " + left.map(actorName).join(" and ") + " watch" + (left.length > 1 ? "" : "es") + " from the shore." : "."));
  } else {
    s.signalDays = (s.signalDays || []).slice(-2); // the ship is gone; one more seen signal for the rest
    notes.push(boarded.map(actorName).join(" and ") + " sail" + (boarded.length > 1 ? "" : "s")
      + " away. You stay. Another signal, another ship, for whoever is left.");
  }
  return { ok: true, msg: notes[0] || "Rescued.", notes, boarded: boarded.map(a => a.id),
    left: left.map(a => a.id), heroBoarded, over: !!s.over };
}

// Wave the boat off, or let the window run out: the ship leaves, the signal
// count drops back to two seen days, and the party judges the call.
export function dismissRescue(s, expired = false) {
  if (!s?.rescue || s.over) return null;
  s.rescue = null;
  s.signalDays = (s.signalDays || []).slice(-2);
  for (const a of aliveActors(s).slice(1)) applyRelEvent(a, "planFailed", 0.5);
  const text = expired ? "The boat waited as long as it could, then pulled away without you."
    : "You wave the boat off. Another signal, another ship — if one comes.";
  recordParty(s, "rescue", null, text);
  return text;
}
export const expireRescue = s => s?.rescue && !s.over && s.time >= s.rescue.until
  ? dismissRescue(s, true) : null;

// Raft boarding facts (M2): capacity by raft size (base 2, enlarged 3),
// who is chosen to board and who stays. With no ids chosen, the default is
// everyone living who is already at the raft, hero first in fixed actor
// order, up to capacity — voyage.js refuses an ambiguous default (someone
// left by accident) and asks for an explicit choice instead.
export const RAFT_GATHER = 2; // boarding reach, as at the rescue boat
export const raftCandidates = s => !s?.raft ? [] : aliveActors(s).map(a => ({
  id: a.id, name: actorName(a), hero: a === heroOf(s),
  dist: Math.abs(a.x - s.raft.x) + Math.abs(a.y - s.raft.y),
  here: Math.abs(a.x - s.raft.x) + Math.abs(a.y - s.raft.y) <= RAFT_GATHER
}));
export function raftBoarding(s, ids) {
  const alive = aliveActors(s), capacity = raftCapacity(s);
  const wanted = Array.isArray(ids) ? [...new Set(ids)] : null;
  const boarded = wanted ? alive.filter(a => wanted.includes(a.id))
    : alive.filter(a => Math.abs(a.x - (s.raft?.x ?? a.x)) + Math.abs(a.y - (s.raft?.y ?? a.y)) <= RAFT_GATHER)
        .slice(0, Math.max(capacity, alive.length === 1 ? 1 : 0));
  return { capacity, boarded: boarded.map(a => a.id),
    left: alive.filter(a => !boarded.includes(a)).map(a => a.id) };
}

// A raft voyage that made it (voyage.js decided the rolls): the boarded are
// rescued, whoever stayed is left behind at the usual conduct cost when the
// hero sails, and sending companions while staying is credited. Hero aboard
// ends the game; hero ashore, the game goes on without the raft.
export function finishRaftEscape(s, boardedIds, opts = {}) {
  const alive = aliveActors(s), hero = heroOf(s);
  const boarded = alive.filter(a => (boardedIds || []).includes(a.id));
  const left = alive.filter(a => !boarded.includes(a));
  const heroBoarded = boarded.includes(hero), notes = [...(opts.notes || [])];
  if (heroBoarded && left.length) {
    recordConduct(s, "leftBehind", { targets: left });
    for (const a of left) if (refusesToLeave(a)) {
      applyRelEvent(a, "leftBehind", 0.5); // devoted: being left is a second wound
      notes.push(actorName(a) + " has to be held back from the raft.");
    }
  }
  if (!heroBoarded && boarded.length)
    recordConduct(s, "rescueCompanion", { targets: left.filter(a => a !== hero) });
  for (const a of boarded) {
    a.fate = "rescued"; a.fateAt = s.time; a.task = null; a.order = null; a.queue = [];
    recordParty(s, "boarded", a, actorName(a) + " sailed away on the raft.");
  }
  for (const a of left)
    recordParty(s, heroBoarded ? "left" : "rescue", a,
      actorName(a) + (heroBoarded ? " was left behind on the island." : " stayed on the island."));
  s.raft = null;
  if (heroBoarded) {
    s.escaped = s.over = true; s.cause = "rescued by raft";
    s.ending = { via: "raft", dog: !!opts.dog };
  }
  return { boarded: boarded.map(a => a.id), left: left.map(a => a.id), heroBoarded, notes };
}

// Ending facts off the actors: who boarded, who is still on the island,
// who died (and how). endText and the journal word these; nothing saved
// twice beyond fate/deathCause and s.ending { via, dog }.
export function endingFacts(s) {
  const actors = Array.isArray(s?.actors) ? s.actors : [];
  return {
    boarded: actors.filter(a => a.fate === "rescued").map(actorName),
    left: actors.filter(a => a.hp > 0 && !a.fate).map(actorName),
    deserted: actors.filter(a => a.hp > 0 && a.fate === "deserted").map(actorName),
    died: actors.filter(a => a.hp <= 0).map(a => ({ name: actorName(a), cause: a.deathCause || "died" })),
    dog: !!s?.ending?.dog, via: s?.ending?.via || null
  };
}
export const cleanEnding = v => v && typeof v === "object"
  ? { via: ["signal", "flash", "raft"].includes(v.via) ? v.via : "signal", dog: v.dog === true } : null;
