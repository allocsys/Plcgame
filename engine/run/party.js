// Companion execution (plan.md Companion C4): the decision layer
// (planning/party.js) assigns each idle companion a task; here it is carried
// out tick by tick in fixed actor order — travel a tile at a time, then work
// for the act's usual ticks, then the act itself resolves through doAct with
// noAdvance (the ticks were already spent, one per shared tick, so a
// companion's fishing takes the same hours the hero's does and needs drain
// in the mode the task implies: sleep tasks sleep, travel moves, work works).
// Registered with tick.js rather than imported by it: doAct advances time
// through tick, and tick must not import doAct back (import cycle).
import { actorName, actorView, aliveActors, companionNote, heroOf, isAlive } from "../actors/actor.js";
import { applyRelEvent } from "../actors/bond.js";
import { recordParty } from "../actors/party-log.js";
import Items from "../items/items.js";
import { waterCap } from "../items/water.js";
import { campDuplicate, isBuildAct, learnCamp, noteSiting, noteTrek } from "../planning/camp-sense.js";
import { FOLLOW_SLACK, LENDING, chooseAssignments, moveItem, orderFeasible, pullMaterials, taskLabel } from "../planning/party.js";
import { TERRAIN, findPath, tile } from "../world/gen.js";
import { discover } from "../world/discovery.js";
import { fireNear } from "../world/camp.js";
import { ticksFor } from "./conditions.js";
import { doAct } from "./doact.js";
import { registerCompanionRunner } from "./tick.js";

const LABOUR = ["fish", "hunt", "forage", "chop", "gather", "dig", "shelter", "bed", "rack", "bench",
  "storage", "firepit", "hearth", "hut", "expand", "insulate", "garden", "lookout", "spear", "make", "repair", "search"];


function urgentInterrupt(s, actor) {
  const t = actor.task;
  if (!t || t.ordered || !LABOUR.includes(t.act)) return false;
  if (actor.thirst < 28 && t.act !== "drink") return true;
  if (actor.hunger < 28 && !["eat", "cook", "fish", "hunt", "forage"].includes(t.act)) return true;
  if (actor.energy < 22) return true;
  if (actor.warmth < 25 && !fireNear(actorView(s, actor))) return true;
  if ((actor.injury >= 2 || actor.illness >= 2) && (actor.inv.herbs > 0 || actor.inv.medicine > 0)) return true;
  return false;
}

// Before the shared tick: interrupts drop labour for pressing needs, then
// idle companions are assigned in one coordination pass (claims, roles).
function beforeTick(s, world, rng, notes, mode) {
  if (!world || s.over || aliveActors(s).length < 2) return;
  const companions = aliveActors(s).slice(1);
  for (const a of companions) if (urgentInterrupt(s, a) || a.task?.act === "wait") a.task = null; // waiting re-evaluates every tick
  // The hero is on the move: followers leave their odd jobs and keep up.
  const heroMoving = mode === "move";
  if (heroMoving) for (const a of companions) if (a.task?.reason === LENDING && !a.task.ordered) a.task = null;
  // An order that cannot be taken up is dropped with a note, not left to
  // fire much later (#183): no reachable target, or untaken for two days
  // (urgent needs kept outranking it) and gone stale.
  // Lined-up work (todo #5): with no order and no task of their own, the next
  // queued job becomes the order. One that cannot be done is dropped with a
  // note and the one after it is tried.
  for (const a of companions) {
    while (!a.order && !a.task && a.queue?.length) {
      a.order = { ...a.queue.shift(), at: s.time };
      if (orderFeasible(s, a, world)) break;
      notes.push(companionNote(a, "can't " + (a.order.kind === "go" ? "get to the " + a.order.to : "do that here") + " — skipping to the next job."));
      a.order = null;
    }
  }
  for (const a of companions) {
    if (!a.order || a.task) continue;
    const stale = s.time - (a.order.at ?? s.time) > 48;
    if (!stale && orderFeasible(s, a, world)) continue;
    notes.push(companionNote(a, stale ? "drops the old order — too much time has passed."
      : "can't " + (a.order.kind === "go" ? "get to the " + a.order.to : "do that here") + " — dropping that order."));
    applyRelEvent(a, "planFailed", 0.7);
    a.order = null;
  }
  const idle = companions.filter(a => !a.task);
  if (!idle.length) return;
  const assigned = chooseAssignments(s, world, idle, { heroMoving });
  for (const a of idle) {
    let job = assigned.get(a.id) || { act: "wait", reason: "nothing pressing", claim: null };
    // A camp build is paid from the companions' pooled packs: take the shortfall from the others, or hold off
    // this tick if two jobs wanted the same wood (an ordered job still runs and is refused in the usual way).
    if (job.act !== "wait") {
      const pulled = pullMaterials(s, a, job.act, job.x != null ? { x: job.x, y: job.y } : null);
      for (const t of pulled.taken) notes.push(companionNote(a, "takes " + t.n + " " + t.item + " from " + actorName(t.from) + " for the " + job.act + "."));
      if (!pulled.ok && !job.ordered) job = { act: "wait", reason: "short of materials", claim: null };
    }
    const travel = job.x != null && (job.x !== a.x || job.y !== a.y);
    const workTicks = job.act === "wait" ? 4 : Math.max(1, ticksFor(actorView(s, a), job.act === "goto" || job.act === "help" || job.act === "share" ? "wait" : job.act, world));
    a.task = { act: job.act, reason: job.reason || "", claim: job.claim || null,
      x: job.x ?? null, y: job.y ?? null, item: job.item || null,
      phase: travel ? "travel" : "work",
      left: travel ? 1 : workTicks, total: workTicks, wait: 0, trek: 0,
      at: s.time, until: s.time + Math.min(24, (travel ? Math.abs(job.x - a.x) + Math.abs(job.y - a.y) : 0) + 12),
      ordered: !!job.ordered, helpId: job.helpId ?? null, receive: !!job.receive };
    if (job.ordered) a.order = null; // taken up; outcome lands on completion
    if (job.act !== "wait") notes.push(companionNote(a, taskLabel(a.task) + ".")); // waiting is HUD-visible, not log spam
  }
}

const modeFor = (actor, heroMode) => {
  const t = actor.task;
  if (!t) return heroMode;
  if (t.act === "sleep") return "sleep";
  if (t.phase === "travel" || t.act === "goto" || t.act === "help" || t.act === "share") return "move";
  if (t.act === "wait" && actor.stance === "follow") return heroMode; // resting with the hero
  return "work";
};

// One step toward (tx, ty), terrain cost paid in waiting ticks. True on
// arrival, false still travelling, null when there is no path at all
// (unreachable, unwalkable, or beyond MAX_PATH) — the caller decides
// whether that means give up (#167) or act in place and be refused.
function stepToward(s, actor, world, tx, ty, notes) {
  if (actor.x === tx && actor.y === ty) return true;
  const path = findPath(world, actor.x, actor.y, tx, ty);
  if (!path?.length) return null;
  const [nx, ny] = path[0], cost = TERRAIN[tile(world, nx, ny)]?.cost || 1;
  if (cost > 1 && (actor.task.wait || 0) < cost - 1) { actor.task.wait++; return false; }
  actor.task.wait = 0; actor.task.trek = (actor.task.trek || 0) + 1;
  actor.x = nx; actor.y = ny;
  const events = [];
  discover(actorView(s, actor), events, world);
  for (const e of events) if (e.msg) notes.push(companionNote(actor, e.msg));
  return actor.x === tx && actor.y === ty;
}

function finish(s, actor, world, rng, notes, ok, msg) {
  const t = actor.task;
  if (t?.act !== "wait") notes.push(companionNote(actor, msg));
  if (t?.ordered) applyRelEvent(actor, ok ? "planWorked" : "planFailed", 0.7);
  const trek = t?.trek >= 10 ? noteTrek(actor, t.trek) : null;
  if (trek) { notes.push(companionNote(actor, trek)); recordParty(s, "lesson", actor, actorName(actor) + " learned: " + trek); }
  actor.task = null;
}

function complete(s, actor, world, rng, notes) {
  const t = actor.task, view = actorView(s, actor), name = actorName(actor);
  if (t.act === "help" || t.act === "share") {
    const target = aliveActors(s).find(a => a.id === t.helpId) || heroOf(s);
    // receive (#182): the target feeds this actor, not the other way round.
    const giver = t.receive ? target : actor, receiver = t.receive ? actor : target;
    let msg = null;
    if (t.item && moveItem(giver, receiver, t.item, 1))
      msg = t.receive ? "is given " + t.item + " by " + actorName(target) + "."
        : "gives " + actorName(target) + " " + t.item + ".";
    else if (t.act === "share") {
      const food = Object.keys(Items).find(k => Items[k].eat && !Items[k].eat.cooksTo && giver.inv[k] > 0);
      if (food && moveItem(giver, receiver, food, 1))
        msg = t.receive ? "is fed by " + actorName(target) + " (" + food + ")."
          : "shares " + food + " with " + actorName(target) + ".";
      else if (giver.water?.clean > 0 && waterCap(receiver) > (receiver.water.clean + receiver.water.dirty)) {
        giver.water.clean--; receiver.water.clean++;
        msg = t.receive ? "is given clean water by " + actorName(target) + "."
          : "shares clean water with " + actorName(target) + ".";
      }
    }
    if (msg) {
      applyRelEvent(actor, receiver.injury >= 2 || receiver.hp < receiver.max * 0.25 ? "rescue" : "helped", 0.7);
      if (t.act === "share") applyRelEvent(actor, "sharedMeal", 0.5);
    }
    return finish(s, actor, world, rng, notes, !!msg,
      msg || (t.receive ? actorName(target) + " has nothing to share." : "has nothing to share."));
  }
  if (t.act === "goto") return finish(s, actor, world, rng, notes, true, "arrives (" + t.reason + ").");
  // Camp sense at completion too: the hero may have built it meanwhile.
  if (isBuildAct(t.act) && campDuplicate(s, actor, t.act)) {
    const lesson = learnCamp(actor, "duplicate");
    if (lesson) recordParty(s, "lesson", actor, actorName(actor) + " learned: " + lesson);
    return finish(s, actor, world, rng, notes, true,
      "stands down — the camp already has one. " + (lesson || ""));
  }
  const hurt0 = actor.injury;
  const ev = doAct(view, world, t.act, rng, { item: t.item || undefined, noAdvance: true });
  for (const n of ev.notes || []) notes.push(companionNote(actor, n));
  if (ev.ok && isBuildAct(t.act)) {
    const lesson = noteSiting(s, actor, t.act);
    if (lesson) { notes.push(companionNote(actor, lesson)); recordParty(s, "lesson", actor, name + " learned: " + lesson); }
  }
  if (actor.injury > hurt0 && (t.ordered || actor.stance === "follow"))
    applyRelEvent(actor, "injuryCaused", 0.5); // hurt doing what the hero asked / following them
  finish(s, actor, world, rng, notes, ev.ok, ev.msg || taskLabel(t) + ".");
}

// After the shared tick: each companion progresses their task one tick, in
// fixed actor order, rolls from the same rng in that order.
function afterTick(s, world, rng, notes) {
  if (!world || s.over) return;
  for (const actor of aliveActors(s).slice(1)) {
    const t = actor.task;
    if (!t || !isAlive(actor)) continue;
    if (t.act === "goto" && t.reason.startsWith("following")) {
      const hero = heroOf(s); t.x = hero.x; t.y = hero.y;
      if (Math.abs(actor.x - hero.x) + Math.abs(actor.y - hero.y) <= FOLLOW_SLACK) { actor.task = null; continue; }
    }
    if ((t.act === "help" || t.act === "share")) {
      const target = aliveActors(s).find(a => a.id === t.helpId) || heroOf(s);
      t.x = target.x; t.y = target.y;
      if (Math.abs(actor.x - target.x) + Math.abs(actor.y - target.y) > 1) {
        // No path, or the deadline passed while chasing a moving target:
        // give up with a note instead of freezing on the task (#167).
        if ((Number.isInteger(t.until) && s.time > t.until)
          || stepToward(s, actor, world, t.x, t.y, notes) === null)
          finish(s, actor, world, rng, notes, false, "can't reach " + actorName(target) + ".");
        continue;
      }
      complete(s, actor, world, rng, notes); continue;
    }
    if (t.phase === "travel" && t.x != null) {
      if (stepToward(s, actor, world, t.x, t.y, notes) === false) continue; // null: unreachable, fall through and let the act refuse in place
      t.phase = "work";
      t.left = t.total = Math.max(1, ticksFor(actorView(s, actor), t.act === "goto" ? "wait" : t.act, world));
      if (t.act === "goto") { complete(s, actor, world, rng, notes); }
      continue; // the travel tick is spent arriving
    }
    if (--t.left > 0) continue;
    complete(s, actor, world, rng, notes);
  }
}

registerCompanionRunner({ beforeTick, modeFor, afterTick });
export { beforeTick, modeFor, afterTick, moveItem };
