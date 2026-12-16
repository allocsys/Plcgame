// Executing a plan tick by tick: prerequisites, provisioning, the planner's
// interruptions (needs, weather, predators, comfort) and stopping rules.
import { predatorRisk } from "../actors/predators.js";
import Cd from "../character/conditions.js";
import { vitals } from "../character/health.js";
import Mood from "../character/mood.js";
import { builder, knows } from "../character/skills.js";
import { dayNum, isNight, seasonOf } from "../core/clock.js";
import { LOW } from "../core/needs.js";
import { forecast, raining, weatherOf, wx } from "../core/weather.js";
import { BED, GARMENTS, HEAVY, bedHere, overheating, wearFactor } from "../items/clothing.js";
import { FIRE_LOW, WOOD } from "../items/fire.js";
import { smoking } from "../items/spoilage.js";
import { toolWork } from "../items/tools.js";
import { carried, waterAt } from "../items/water.js";
import Pl from "../planning/planner.js";
import { campDuplicate, isBuildAct, learnCamp, noteSiting, placementWalk } from "../planning/camp-sense.js";
import { recordParty } from "../actors/party-log.js";
import { actorName, heroOf } from "../actors/actor.js";
import { companionSpots, setTraceSink } from "./tick.js";
import "./party.js"; // registers the companion runner with tick (C4)
import { ACTS } from "./acts.js";
import { approach } from "./approach.js";
import { ticksFor } from "./conditions.js";
import { doAct } from "./doact.js";
import { MAX_REPEAT, MAX_TICKS, STOP_HP, goKind, walkTo } from "./plans.js";
import { MAX_PREP, PREP_TICKS, homeGo, prerequisite, wantsSpear } from "./prereq.js";
import { fireNear, sheltered, stokeFire } from "../world/camp.js";
import { discover } from "../world/discovery.js";
import { atSite } from "../world/kinds.js";
import { atKind, findDist, findNear, homeShelter, nearKind } from "../world/targets.js";

// Execute a sanitized plan. Each event is stamped with t (the clock), at (index in the trail) and v (health and needs) as of the moment
// it happened, so the UI can play the plan back over time. Mutates state. Returns { events, ticks, stopped, trail } where each event is { act, ok, msg, notes } and trail is the tiles walked, [[x, y], ...] from the start.
// A failed walk ends the plan (the rest assumed you got there). A failed act only costs time. Plans also end on death, rescue,
// low health or when the per-command time budget is used up.
// Wraps the run to record where the companions stand at every tick (res.moves,
// [[time, [[id, x, y], ...]], ...] from the start), so playback can walk them
// instead of teleporting them to where they ended up.
export function runPlan(s, world, plan, rng = Math.random) {
  const moves = [[s.time, companionSpots(s)]];
  setTraceSink(moves);
  try { return { ...runPlanCore(s, world, plan, rng), moves }; } finally { setTraceSink(null); }
}

function runPlanCore(s, world, plan, rng) {
  const events = [], start = s.time, ctx = { budget: MAX_TICKS, trail: [[s.x, s.y]] };
  let stopped = null;
  Object.defineProperty(events, "push", { value: ev => Array.prototype.push.call(events, Object.assign(ev, { t: s.time, at: ctx.trail.length - 1, v: vitals(s) })) });
  const todo = [...plan.route.map(([x, y]) => ({ act: "goto", x, y })), ...plan.steps];
  discover(s, events, world); // a camp or a site right beside you from the start
  const q = {
    acts: ACTS, fireNear, sheltered: s => sheltered(s, world),
    hasNear: (s, kind) => !!findNear(world, s, kind),
    travels: (s, act, st) => !!approach(s, world, act, st),
    atWater: s => !!waterAt(s, world, s.x, s.y),
    trip: (s, st) => st.act === "goto" ? (st.to ? findDist(world, s, st.to) : findDist(world, s, null, st.x, st.y)) ?? 0
      : approach(s, world, st.act, st) ? findDist(world, s, approach(s, world, st.act, st)) ?? 0 : 0,
    within: (s, kind, steps) => !!findNear(world, s, kind, steps),
    dueTrapWithin: (s, steps, due) => (s.traps || []).some(t => s.time - t.set >= due && (findDist(world, s, null, t.x, t.y) ?? 99) <= steps),
    isNight, weather: weatherOf, FIRE_LOW, WOOD, LOW, BED, GARMENTS, HEAVY, overheating, knows, bedHere, builder, dayNum,
    home: s => !!homeShelter(s, world),
    fit: s => !s.injury && !s.illness && s.energy >= 35 && !Cd.shuns(s, "hunt") && !Mood.avoids(s, "hunt"),
    smoking,
    predatorRisk: s => predatorRisk(s, world),
    forecast: s => forecast(s).code,
    season: s => seasonOf(s),
    wantsSpear,
    toolWork, wearFactor
  };
  const say = (ok, msg) => events.push({ act: "plan", ok, msg, notes: [] });
  // Carry out one step, doing whatever it needs first. needs = interrupt the work for hunger, thirst, cold or exhaustion.
  function achieve(st, needs) {
    // The hero's current step is their visible task (C4), claimed so
    // companions coordinate around it from the first tick of the walk.
    const heroActor = heroOf(s);
    if (heroActor) heroActor.task = { act: st.act, reason: needs ? "ordered" : "getting ready",
      claim: ["fire","shelter","bed","rack","bench","storage","firepit","hearth","hut","expand","insulate","garden","lookout"].includes(st.act) ? "build:" + st.act : null,
      x: s.x, y: s.y, item: st.item || null, phase: "work", left: 1, wait: 0, at: s.time, until: s.time + 24, ordered: false, helpId: null };
    // Camp sense (M7), hero included: never a second fire while one burns
    // near camp, no duplicate building within camp range — walk to, stoke or
    // upgrade what stands, and learn the lesson. A new building far from the
    // camp cluster is sited with the camp first, as well as this actor can.
    if (isBuildAct(st.act) && !st.campChecked && !stopped && !s.over) {
      const hero = heroOf(s), dup = campDuplicate(s, hero, st.act);
      if (dup) {
        say(true, dup.why);
        const lesson = learnCamp(hero, "duplicate");
        if (lesson) { say(true, lesson); recordParty(s, "lesson", hero, actorName(hero) + " learned: " + lesson); }
        if (!walkTo(s, world, dup.x, dup.y, ctx, events, rng, "You arrive at the camp " + (st.act === "fire" ? "fire." : st.act + "."))) { stopped = s.over ? "over" : "walk"; return; }
        if (dup.act !== "goto") achieve({ act: dup.act, campChecked: true }, false);
        return;
      }
      const place = placementWalk(s, world, hero, st.act);
      if (place) {
        say(true, "You site it with the camp, where it belongs.");
        if (!walkTo(s, world, place.x, place.y, ctx, events, rng, "You arrive at the camp.")) { stopped = s.over ? "over" : "walk"; return; }
        st = { ...st, campChecked: true };
      }
    }
    // An explicit order to boil water is never swapped for a plain drink: if no fire can be made, the step is skipped instead.
    if (st.act === "drink" && st.boil && !fireNear(s) && s.inv.wood < WOOD.fire && !nearKind(s, world, "forest") && !(carried(s).clean && !carried(s).dirty && !waterAt(s, world, s.x, s.y))) {
      say(false, "You have no wood and no way to make a fire, so you cannot boil water.");
      return;
    }
    // Do whatever the act needs first (find food, gather wood, light a fire), one engine-chosen step at a time.
    let said = null;
    let t0 = s.time, prep = 0, repeats = 0;
    const want = st.want, goal = want ? (want.total ? want.n : s.inv[want.item] + want.n) : 0;
    if (want && s.inv[want.item] >= goal) { say(true, "You already have " + s.inv[want.item] + " " + want.item + "."); return; }
    for (; !stopped && !s.over; prep++) {
      const tries = prep;
      let pre = tries < MAX_PREP && s.time - t0 < PREP_TICKS ? prerequisite(s, world, st, tries) : null;
      let cur = pre ? { act: pre.act, ...(pre.want ? { want: pre.want } : {}), ...(pre.item ? { item: pre.item } : {}) } : st; // a prep step keeps its want, so approach() walks to the right animal
      // A prep step may need prep of its own (cure -> boil salt -> light a fire; raft -> make parts -> twist rope):
      // ask again for the step in hand, a few deep, so chains of making resolve instead of failing in place.
      for (let depth = 0; pre && cur.act !== "goto" && depth < 3; depth++) {
        const deeper = prerequisite(s, world, cur, tries);
        if (!deeper) break;
        pre = deeper;
        cur = { act: pre.act, ...(pre.want ? { want: pre.want } : {}), ...(pre.item ? { item: pre.item } : {}) };
      }
      // A camp fire burning within range (lit on the way, maybe by a companion) is walked to, never doubled.
      const camp = cur.act === "fire" && !fireNear(s) ? campDuplicate(s, heroOf(s), "fire") : null;
      if (camp) {
        say(true, camp.why);
        if (!walkTo(s, world, camp.x, camp.y, ctx, events, rng, "You arrive at the camp fire.")) { stopped = s.over ? "over" : "walk"; break; }
        if (pre) continue;
        break;
      }
      if (needs && pre?.act !== "goto") { const tm = s.time; if (!tend(cur.act, st.act)) break; if (s.time > tm) t0 += s.time - tm; }
      if (pre && pre.why !== said) { said = pre.why; say(true, pre.why); }
      // The next thing to do is to walk to something you already have (your shelter, a burning fire): go, then look again.
      if (pre && pre.act === "goto") {
        if (!walkTo(s, world, pre.x, pre.y, ctx, events, rng, pre.arrive || "You arrive at " + (atSite(world, "cave", pre.x, pre.y) ? "the cave." : atKind(s, world, "shelter", pre.x, pre.y) ? "your shelter." : atKind(s, world, "bed", pre.x, pre.y) ? "your bed." : atKind(s, world, "rack", pre.x, pre.y) ? "the drying rack." : "the fire."))) stopped = s.over ? "over" : "walk";
        t0 = s.time; // the walk is not part of the time allowed for getting ready
        continue;
      }
      // Not at the right place for this act (the plan's route was off or missing): walk to the nearest right place first.
      const hold = pre && (st.act === "drink" && cur.act === "fire" && !raining(s) && !carried(s).dirty ? "water" : st.act === "treat" && cur.act === "forage" ? "forest" : null);
      const kind = approach(s, world, cur.act, cur) || (hold && !atKind(s, world, hold, s.x, s.y) ? hold : null);
      if (kind && !goKind(s, world, kind, ctx, events, rng, true)) { stopped = s.over ? "over" : "walk"; break; }
      if (ctx.budget < ticksFor(s, cur.act)) { stopped = "time"; break; }
      const hp0 = s.hp, tm0 = s.time, seen0 = s.predators?.last, ev = doAct(s, world, cur.act, rng, { ...cur, reason: pre ? "getting ready" : "ordered" });
      if (s.predators?.last !== seen0) ev.predator = true; // the painter shows its eyes for this step
      ctx.budget -= s.time - tm0;
      events.push(ev);
      if (ev.ok && isBuildAct(cur.act)) { const lesson = noteSiting(s, heroOf(s), cur.act);
        if (lesson) { say(true, lesson); recordParty(s, "lesson", heroOf(s), actorName(heroOf(s)) + " learned: " + lesson); } }
      if (!s.over && s.hp < hp0 && s.hp <= s.max * STOP_HP) { stopped = "hurt"; break; }
      if (!pre) {
        if (!want || s.inv[want.item] >= goal || ++repeats >= MAX_REPEAT) break;
        prep = -1; t0 = s.time; // another go, with a fresh allowance for getting ready
      }
    }
    if (want && !s.over && s.inv[want.item] < goal) say(false, "You stop with " + s.inv[want.item] + " of " + goal + " " + want.item + ".");
  }
  // Deal with anything pressing before working on. false = the work has to be dropped.
  function tend(act, goal) {
    const camp = Pl.campDue(s, act, goal, q);
    if (camp && !stopped && !s.over) {
      s.campTry = dayNum(s.time); say(true, camp.say);
      for (const step of camp.steps) { if (stopped || s.over || ctx.budget < ACTS[step.act].ticks) break; achieve(step, false); }
    }
    const dress = Pl.dressDue(s, act, goal, q);
    if (dress && !stopped && !s.over && ctx.budget >= ACTS[dress.steps[0].act].ticks) {
      if (dress.made) s.dressTry = dayNum(s.time);
      say(true, dress.say);
      for (const step of dress.steps) { if (stopped || s.over) break; achieve(step, false); }
    }
    const heal = Pl.healthDue(s, act, goal, q);
    if (heal && !stopped && !s.over) tendWound(heal);
    if (stopped || s.over) return false;
    // A recipe from a surplus when spirits or hunger call for it, or broth/tea for the ill. Once a command.
    const recipe = !ctx.recipe && !stopped && !s.over && Pl.recipeDue(s, act, goal, q);
    if (recipe) { ctx.recipe = true; say(true, recipe.say); for (const step of recipe.steps) { if (stopped || s.over || ctx.budget < ACTS[step.act].ticks) break; achieve(step, false); } }
    const cool = Pl.coolDue(s, act, goal, q);
    if (cool && !stopped && !s.over && ctx.budget >= ACTS[cool.steps[0].act].ticks) { say(true, cool.say); achieve(cool.steps[0], false); }
    if (!ctx.fed && !stopped && !s.over && Pl.fireDue(s, act, goal, q)) {
      ctx.fed = true; say(true, "Your fire will be dying down, so you go back to feed it.");
      const wood = s.inv.wood;
      if (!goKind(s, world, "fire", ctx, events, rng, true)) stopped = s.over ? "over" : "walk";
      else if (s.inv.wood === wood && stokeFire(s, false)) say(true, "You feed the fire.");
    }
    const dry = !ctx.dried && Pl.dryDue(s, act, goal, q);
    if (dry && !stopped && !s.over) dryOff(dry);
    // Stored food fetched, a ripe plot harvested, a surplus stashed, an empty plot planted. Once a command.
    const built = !ctx.built && !stopped && !s.over && Pl.buildingDue(s, act, goal, q);
    if (built) { ctx.built = true; say(true, built.say); achieve(built.steps[0], false); }
    // Hungry, with a trap set a while ago a short walk away, he checks it before looking for food some other way. Once a command.
    const trap = !ctx.trapped && !stopped && !s.over && Pl.trapDue(s, act, goal, q);
    if (trap) { ctx.trapped = true; say(true, trap.say); achieve(trap.steps[0], false); }
    // Dusk with predators likely and no fire: light one before dark. Once a command, so a failed lighting is not retried.
    const guard = !ctx.guarded && !stopped && !s.over && Pl.predatorDue(s, act, goal, q);
    if (guard) { ctx.guarded = true; say(true, guard.say); achieve(guard.steps[0], false); }
    // The dog is hungry and there is food to spare: he is fed from the surplus, once a command,
    // never from the castaway's own next meal (planner.js dogDue keeps the bounds).
    const dog = !ctx.dogFed && !stopped && !s.over && Pl.dogDue(s, act, goal, q);
    if (dog) { ctx.dogFed = true; say(true, dog.say); achieve(dog.steps[0], false); }
    // Low mood with every need met: a comfort first (a cooked meal, a rest by the fire), once a command.
    const comfort = !ctx.comforted && !stopped && !s.over && Pl.comfortDue(s, act, goal, q);
    if (comfort) { ctx.comforted = true; say(true, comfort.say); for (const step of comfort.steps) { if (stopped || s.over || ctx.budget < ACTS[step.act].ticks) break; achieve(step, false); } }
    for (const { need, below, giveUp, say: line } of Pl.pressing(s, act, goal, q)) {
      if (stopped || s.over) continue;
      const fits = !need.takes || ctx.budget >= ACTS[need.takes].ticks; // no time left to deal with it: only the fail check below applies
      if (fits) say(true, line);
      const enough = Math.max(need.enough, below);
      for (let i = 0; fits && i < 3 && s[need.key] < enough && !stopped && !s.over; i++) {
        const before = s[need.key];
        achieve(need.step, false);
        if (s[need.key] <= before) break;
      }
      // Still badly off, or help is far and it did not work: the job is left for later.
      if (need.fail && s[need.key] < giveUp && !stopped && !s.over) { say(false, need.fail); stopped = "needs"; }
    }
    // A broken or nearly broken tool is remade or mended before the job that uses it, gathering what it needs first.
    // Once a command: if the materials are not to be had, the job goes ahead without it rather than trying again.
    const tool = !ctx.tooled && !stopped && !s.over && Pl.toolDue(s, act, goal, q);
    if (tool) { ctx.tooled = true; say(true, tool.say); for (const step of tool.steps) { if (stopped || s.over) break; achieve(step, false); } }
    // Tomorrow's sky, as he reads it: fill up before a heatwave, gather wood before a cold snap or a storm, roof before thunder.
    // Once a command, and each prep stops once it is done (full containers, wood in hand, a shelter near), so it cannot loop.
    const skyPrep = !ctx.sky && !stopped && !s.over && Pl.weatherDue(s, act, goal, q);
    if (skyPrep) { ctx.sky = true; say(true, skyPrep.say); for (const step of skyPrep.steps) { if (stopped || s.over) break; achieve(step, false); } }
    // Passing a source with room in the containers, he tops up, once a command.
    const refill = !ctx.filled && !stopped && !s.over && Pl.refillDue(s, act, goal, q);
    if (refill) { ctx.filled = true; say(true, refill.say); achieve(refill.steps[0], false); }
    // In autumn a smaller surplus is put by before winter (salt, rack or pit), once a command.
    const stockpile = !ctx.stockpiled && !stopped && !s.over && Pl.seasonDue(s, act, goal, q);
    if (stockpile) { ctx.stockpiled = true; say(true, stockpile.say); achieve(stockpile.steps[0], false); }
    // A surplus of raw food near a rack is hung to dry before it turns, once a command, after pressing needs are dealt with.
    const hang = !ctx.hung && !stopped && !s.over && Pl.hangDue(s, act, goal, q);
    if (hang) { ctx.hung = true; say(true, hang.say); achieve(hang.steps[0], false); }
    return !stopped && !s.over;
  }
  function tendWound(heal) {
    if (heal.say) say(true, heal.say);
    if (!s.inv.herbs && !s.inv.medicine) s.healTry = dayNum(s.time);
    for (let i = 0; i < heal.tries && !s.inv.herbs && !s.inv.medicine && !stopped && !s.over && ctx.budget >= ACTS.forage.ticks; i++) achieve({ act: "forage" }, false);
    if ((s.inv.herbs || s.inv.medicine) && !stopped && !s.over && ctx.budget >= ACTS.treat.ticks) achieve({ act: "treat" }, false);
    else if (heal.fail && !stopped && !s.over) { say(false, heal.fail); stopped = "needs"; }
  }
  // Get under cover or beside a fire and wait there until the worst of the wet is gone. Once a command.
  function dryOff(dry) {
    ctx.dried = true; say(true, dry.say);
    const home = dry.home && homeGo(s, world, "");
    if (home && !walkTo(s, world, home.x, home.y, ctx, events, rng, "You arrive at your shelter.")) { stopped = s.over ? "over" : "walk"; return; }
    for (const step of dry.steps) { if (stopped || s.over || ctx.budget < ACTS[step.act].ticks) return; achieve(step, false); }
    const drying = () => sheltered(s, world) || (fireNear(s) && !wx(s).wet);
    for (let i = 0; i < 6 && !stopped && !s.over && ctx.budget > 0 && s.wet >= Pl.DRY && drying(); i++) achieve({ act: "wait" }, false);
  }
  // Gather what the rest of the plan will use up before walking off to use it. skip = steps that trip made unnecessary.
  const skip = new Set();
  let muddled = false;
  function provision(from) {
    if (Cd.foggy(s)) { if (!muddled && Pl.shortfalls(s, todo.slice(from), q).length) { muddled = true; say(false, "Your head is too foggy to think ahead."); } return; }
    for (const { item, total, redundant } of Pl.shortfalls(s, todo.slice(from), q)) {
      if (stopped || s.over) return;
      say(true, "You need " + total + " " + item + " for what you have in mind, so you gather it before setting out.");
      achieve({ act: Pl.MATERIALS[item].act, want: { item, n: total, total: true } }, true);
      if (s.inv[item] >= total) redundant.forEach(st => skip.add(st));
    }
    // Setting out on a long trip with room in the containers, he fills up first while water is still near.
    const fill = !ctx.filled && !stopped && !s.over && Pl.fillDue(s, todo[from], q);
    if (fill) { ctx.filled = true; say(true, fill.say); achieve(fill.steps[0], true); }
  }
  for (let i = 0; i < todo.length; i++) {
    const st = todo[i];
    if (s.over) break;
    if (i === 0 || st.act === "goto") provision(i);
    if (stopped === "over") stopped = null;
    if (stopped || s.over) break;
    if (skip.has(st)) continue;
    if (st.act === "goto") {
      const ok = st.to ? goKind(s, world, st.to, ctx, events, rng) : walkTo(s, world, st.x, st.y, ctx, events, rng);
      if (!ok) { stopped = s.over ? null : "walk"; break; }
      continue;
    }
    achieve(st, true);
    if (stopped === "over") stopped = null;
    if (stopped) break;
  }
  return { events, ticks: s.time - start, stopped, trail: ctx.trail };
}
