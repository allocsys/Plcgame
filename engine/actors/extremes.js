// Conduct extremes (plan.md L3): what very low leadership eventually costs,
// and the warning that always comes first. A companion whose grievance,
// bond, mood and traits judge the hero harshly enough starts a saved crisis
// (s.crisis): two days of visible warning — reaction line, journal, party
// log, a strip chip with a choice (confront / share / let go) — before
// anything irreversible happens. Ignored, it lands: theft of supplies,
// desertion with their own pack (they may return if leadership improves),
// or mutiny (the mutineer takes over as leader and the player continues as
// them, or leaves with their supporters). Nothing here is sudden: thresholds
// are conductRisk's, the risk score is per companion and trait-judged, and
// amends before the deadline clear it. The high end (crisisLoyalty in
// conduct.js) is wired into persuasion, predators and raft consent.
// All rolls are the caller's seeded rng, in fixed actor order.
import { clamp, isInt } from "../core/util.js";
import { FOOD } from "../items/food.js";
import Items from "../items/items.js";
import { stock, unstock } from "../items/spoilage.js";
import { carried, setWater, waterCap } from "../items/water.js";
import { PARTY_CAP, actorName, actorView, aliveActors, heroOf, isAlive } from "./actor.js";
import { applyRelEvent, charisma, ensureRel, hasTrait, leading, relOf, startRel } from "./bond.js";
import { conductOf, ensureConduct, recordConduct } from "./conduct.js";
import { recordParty } from "./party-log.js";

export const EXTREMES = {
  warnTicks: 48, // two days of warning before an extreme lands
  theftChoiceTicks: 24, // a day to answer a theft before it hardens
  cooldownTicks: 120, // five quiet days after a crisis resolves
  returnAfter: 72, returnChance: 0.1
};
export const CRISIS_KINDS = ["theft", "desertion", "mutiny"];
const READY = FOOD.filter(k => !Items[k].eat.cooksTo);

export function cleanCrisis(v, time = 0) {
  if (!v || typeof v !== "object") return null;
  if (v.kind === "cooldown")
    return isInt(v.until) && v.until > time ? { kind: "cooldown", stage: "cooldown",
      actorId: null, since: isInt(v.since) ? clamp(v.since, 0, time) : time, until: v.until, stolen: null } : null;
  if (!CRISIS_KINDS.includes(v.kind) || !isInt(v.actorId) || !isInt(v.until)) return null;
  const stolen = v.stolen && typeof v.stolen === "object" ? {
    food: Object.fromEntries(Object.entries(v.stolen.food || {})
      .filter(([k, n]) => READY.includes(k) && isInt(n) && n > 0).map(([k, n]) => [k, Math.min(n, 99)])),
    items: Object.fromEntries(Object.entries(v.stolen.items || {})
      .filter(([k, n]) => Items[k] && isInt(n) && n > 0).map(([k, n]) => [k, Math.min(n, 99)])),
    water: isInt(v.stolen.water) ? clamp(v.stolen.water, 0, 9) : 0
  } : null;
  return { kind: v.kind, stage: v.stage === "done" ? "done" : "warning",
    actorId: v.actorId, since: isInt(v.since) ? clamp(v.since, 0, time) : time,
    until: v.until, stolen, ...(isInt(v.triedAt) ? { triedAt: clamp(v.triedAt, 0, time) } : {}) };
}
export const activeCrisis = s => s?.crisis && CRISIS_KINDS.includes(s.crisis.kind) ? s.crisis : null;

// How close one companion is to breaking, 0..100ish: conduct and grievance
// lead, bond/mood/respect and traits judge. Loyal forgives longest.
export function extremeRisk(s, a) {
  if (!a || a === heroOf(s) || !isAlive(a)) return 0;
  const rel = relOf(a), mood = Number.isFinite(a.mood) ? a.mood : 55;
  let risk = (35 - conductOf(s)) * 1.2 + rel.grievance * 0.55
    + (45 - rel.bond) * 0.45 + (45 - mood) * 0.25 + (40 - rel.respect) * 0.2;
  if (hasTrait(a, "proud")) risk += 8;
  if (hasTrait(a, "stubborn")) risk += 6;
  if (hasTrait(a, "wary")) risk += 6;
  if (hasTrait(a, "fairMinded")) risk += 5;
  if (hasTrait(a, "reckless")) risk += 5;
  if (hasTrait(a, "pragmatic")) risk += Math.min(a.hunger ?? 80, a.thirst ?? 80) < 40 ? 5 : -4;
  if (hasTrait(a, "cautious")) risk -= 4;
  if (hasTrait(a, "loyal")) risk -= 18;
  if (Math.min(a.hunger ?? 80, a.thirst ?? 80, a.warmth ?? 80) < 30) risk += 6;
  return clamp(risk, 0, 120);
}

const heroSupplies = s => READY.reduce((n, k) => n + (heroOf(s).inv?.[k] || 0), 0)
  + (s.stores || []).reduce((n, t) => n + READY.reduce((m, k) =>
    m + (t.food?.[k] || []).reduce((x, b) => x + b[0], 0), 0), 0);

// Which extreme this companion is heading for, or null. Mutiny needs the
// lowest conduct, desertion the next, theft is the earlier, smaller break.
export function extremeKind(s, a) {
  const score = conductOf(s), rel = relOf(a), risk = extremeRisk(s, a);
  if (score < 12 && risk >= 55 && (rel.grievance >= 50 || rel.bond <= 30)) return "mutiny";
  if (score < 20 && risk >= 50 && (rel.grievance >= 40 || rel.bond <= 35)) return "desertion";
  if (score < 30 && risk >= 42 && rel.grievance >= 35
    && (heroSupplies(s) > READY.reduce((n, k) => n + (a.inv?.[k] || 0), 0) || (a.hunger ?? 80) < 40))
    return "theft";
  return null;
}

const cooldown = (s, ticks = EXTREMES.cooldownTicks) => {
  s.crisis = { kind: "cooldown", stage: "cooldown", actorId: null,
    since: s.time, until: s.time + ticks, stolen: null };
};
const actorById = (s, id) => (s.actors || []).find(a => a.id === id) || null;
const supportersOf = (s, leader) => aliveActors(s).slice(1)
  .filter(a => a !== leader && (relOf(a).grievance >= 35 || relOf(a).bond < 35)
    && !(hasTrait(a, "loyal") && relOf(a).bond >= 55));

function desert(s, a, why) {
  a.fate = "deserted"; a.fateAt = s.time; a.task = null; a.order = null; a.queue = [];
  recordParty(s, "desertion", a, actorName(a) + " deserted the party.");
  return actorName(a) + " " + why + " They take their own pack and go.";
}

// Theft: ready food from the hero's pack then the storage pit, a couple of
// useful items, clean water — into the thief's pack, recorded exactly.
function doTheft(s, thief) {
  const hero = heroOf(s), stolen = { food: {}, items: {}, water: 0 };
  let foodLeft = 3;
  for (const k of READY) {
    if (!foodLeft) break;
    const take = unstock(s, k, Math.min(foodLeft, hero.inv[k] || 0));
    if (take) { stolen.food[k] = take; stock(actorView(s, thief), k, take); foodLeft -= take; }
  }
  for (const t of s.stores || []) for (const k of READY) {
    if (!foodLeft) break;
    const list = t.food?.[k]; if (!list?.length) continue;
    let take = Math.min(foodLeft, list.reduce((n, b) => n + b[0], 0));
    const got = take;
    while (take > 0 && list.length) {
      const use = Math.min(take, list[0][0]);
      list[0][0] -= use; take -= use; if (!list[0][0]) list.shift();
    }
    if (!list.length) delete t.food[k];
    if (got) { stolen.food[k] = (stolen.food[k] || 0) + got; stock(actorView(s, thief), k, got); foodLeft -= got; }
  }
  let itemLeft = 2;
  for (const k of ["medicine", "herbs", "rope", "wood"]) {
    if (!itemLeft) break;
    const take = Math.min(itemLeft, hero.inv[k] || 0);
    if (take) { hero.inv[k] -= take; thief.inv[k] = (thief.inv[k] || 0) + take; stolen.items[k] = take; itemLeft -= take; }
  }
  const hw = carried(s), takeW = Math.min(2, hw.clean);
  if (takeW) {
    setWater(s, hw.clean - takeW, hw.dirty, hw.risk);
    const tw = carried(actorView(s, thief));
    setWater(actorView(s, thief), Math.min(waterCap(actorView(s, thief)) || tw.clean + takeW, tw.clean + takeW), tw.dirty, tw.risk);
    stolen.water = takeW;
  }
  const total = Object.values(stolen.food).reduce((n, x) => n + x, 0)
    + Object.values(stolen.items).reduce((n, x) => n + x, 0) + stolen.water;
  return total ? stolen : null;
}
const stolenText = stolen => [...Object.entries(stolen.food), ...Object.entries(stolen.items)]
  .map(([k, n]) => n + " " + k).concat(stolen.water ? [stolen.water + " clean water"] : []).join(", ");

// Mutiny lands: takeover when the mutineer can lead (or has support, or is
// too proud to walk away), else they leave with their supporters. Takeover
// hands control to the mutineer; the old hero stays subordinate or walks
// out, by trait and bond. Conduct resets: a new leader is judged afresh.
function doMutiny(s, leader, rng) {
  const hero = heroOf(s), supporters = supportersOf(s, leader);
  const takeover = leading(leader.char) >= 3.4 || supporters.length > 0 || hasTrait(leader, "proud");
  recordParty(s, "mutiny", leader, actorName(leader) + " mutinied against " + actorName(hero) + ".");
  if (!takeover) {
    const notes = [desert(s, leader, "leads a mutiny out of camp.")];
    for (const a of supporters) notes.push(desert(s, a, "goes with the mutineer."));
    cooldown(s);
    return notes;
  }
  const rest = s.actors.filter(a => a !== leader);
  s.actors = [leader, ...rest];
  leader.rel = startRel(leader.char, null); leader.task = null; leader.order = null; leader.queue = [];
  const conduct = ensureConduct(s);
  conduct.score = 50; conduct.masked = 0; conduct.exposures = 0; conduct.pending = null; delete conduct.owed; s.ration = "equal"; // a new leader, a fresh read
  const notes = [actorName(leader) + " takes over the party. " + actorName(hero)
    + " is leader no longer; you carry on as " + actorName(leader) + "."];
  recordParty(s, "takeover", leader, actorName(leader) + " took over in a mutiny.");
  for (const a of aliveActors(s).slice(1)) {
    const base = startRel(a.char, leader.char), old = relOf(a);
    a.rel = { ...base, grievance: Math.round(old.grievance * 0.4),
      bond: clamp(base.bond + (supporters.includes(a) ? 10 : 0), 0, 100) };
    a.task = null; a.order = null; a.queue = [];
  }
  if (isAlive(hero)) {
    const walks = (hasTrait(hero, "proud") || hasTrait(hero, "stubborn") || relOf(hero).bond < 20)
      && (typeof rng === "function" ? rng() : 0.5) < 0.5;
    if (walks) notes.push(desert(s, hero, "will not serve under the mutineer and walks out."));
    else {
      hero.rel = { bond: 25, respect: 30, grievance: 45, together: 0, meals: 0 };
      notes.push(actorName(hero) + " stays, subordinate and watching.");
    }
  }
  cooldown(s, EXTREMES.cooldownTicks + 48);
  return notes;
}

// An ignored crisis lands. Returns log notes.
export function expireCrisis(s, rng) {
  const c = activeCrisis(s);
  if (!c || s.over || s.time < c.until) return [];
  const a = actorById(s, c.actorId);
  if (!a || !isAlive(a) || a === heroOf(s)) { cooldown(s, 48); return []; }
  if (c.kind === "theft" && c.stage === "warning") {
    const stolen = doTheft(s, a);
    if (!stolen) {
      cooldown(s, 72);
      return [actorName(a) + " went through the stores in the night and found nothing worth taking."];
    }
    s.crisis = { ...c, stage: "done", since: s.time,
      until: s.time + EXTREMES.theftChoiceTicks, stolen };
    recordParty(s, "theft", a, actorName(a) + " stole supplies: " + stolenText(stolen) + ".");
    return ["Supplies are missing: " + stolenText(stolen) + ". " + actorName(a)
      + "'s pack is heavier, and they do not deny it. Confront them, share, or let it go."];
  }
  if (c.kind === "theft") { // a theft left unanswered hardens
    const rel = relOf(a);
    if (rel.bond < 35 || rel.grievance >= 55) {
      const note = desert(s, a, "takes the stolen supplies and deserts.");
      cooldown(s);
      return [note];
    }
    cooldown(s, 72);
    return [actorName(a) + " keeps what they took. The party counts its shares twice now."];
  }
  if (c.kind === "desertion") {
    const note = desert(s, a, "has had enough and deserts in the night.");
    cooldown(s);
    return [note];
  }
  return doMutiny(s, a, rng);
}

// Share/amends: the hero hands over food and water from their own pack.
function shareWith(s, a) {
  const hero = heroOf(s);
  let food = 0;
  for (const k of READY) {
    if (food >= 2) break;
    const take = unstock(s, k, Math.min(2 - food, hero.inv[k] || 0));
    if (take) { stock(actorView(s, a), k, take); food += take; }
  }
  const hw = carried(s), water = Math.min(1, hw.clean);
  if (water) {
    setWater(s, hw.clean - water, hw.dirty, hw.risk);
    const tw = carried(actorView(s, a));
    setWater(actorView(s, a), tw.clean + water, tw.dirty, tw.risk);
  }
  return { food, water };
}

// The player's answer to a crisis: confront, share, or let go.
export function resolveCrisis(s, choice, rng) {
  const c = activeCrisis(s), fail = msg => ({ ok: false, msg, notes: [] });
  if (!c || s.over) return fail("There is no crisis to answer.");
  const a = actorById(s, c.actorId);
  if (!a || !isAlive(a)) { cooldown(s, 48); return fail("The moment has passed."); }
  const rel = ensureRel(a, heroOf(s)?.char), name = actorName(a);
  const pick = String(choice || "").replace("-", "").toLowerCase();
  if (pick === "share") {
    const gave = shareWith(s, a);
    if (!gave.food && !gave.water) // sharing nothing is not sharing, at any stage
      return fail("You have no food or clean water of your own to share. Gather some first.");
    recordConduct(s, "shareLoot", { targets: [a] });
    rel.grievance = clamp(rel.grievance - 18, 0, 100);
    rel.bond = clamp(rel.bond + 6, 0, 100);
    recordParty(s, "conduct", a, "The hero shared supplies with " + name + " and the crisis eased.");
    cooldown(s);
    return { ok: true, notes: [], outcome: "shared",
      msg: "You share your own supplies with " + name + ". It is seen, and it counts. The crisis eases." };
  }
  if (pick === "letgo") {
    if (c.kind === "desertion") {
      const note = desert(s, a, "is let go without a fight and deserts.");
      cooldown(s);
      return { ok: true, notes: [], outcome: "deserted", msg: note };
    }
    if (c.kind === "mutiny") {
      const notes = [desert(s, a, "is let go, and takes their mutiny out of camp.")];
      for (const x of supportersOf(s, a)) notes.push(desert(s, x, "goes with them."));
      cooldown(s);
      return { ok: true, notes, outcome: "deserted", msg: notes[0] };
    }
    if (c.stage === "warning") {
      const stolen = doTheft(s, a);
      rel.grievance = clamp(rel.grievance - 12, 0, 100);
      cooldown(s);
      return { ok: true, notes: [], outcome: "theft",
        msg: stolen ? "You let " + name + " take a share (" + stolenText(stolen) + ") without a word. The tension eases."
          : "You let it go. There was nothing in the stores to take." };
    }
    rel.grievance = clamp(rel.grievance - 10, 0, 100);
    rel.bond = clamp(rel.bond + 2, 0, 100);
    cooldown(s, 72);
    return { ok: true, notes: [], outcome: "forgiven",
      msg: "You let the theft go. " + name + " keeps the supplies, and knows you chose not to fight over them." };
  }
  if (pick === "confront") {
    // A failed confront leaves the crisis open and costs no time, so the same
    // tick would roll the same failure and stack its cost on every press.
    if (c.triedAt === s.time) return fail("You have just pressed " + name + " and it did not help. Give it time.");
    const hero = heroOf(s);
    const p = clamp(0.5 + (leading(hero.char) - 3) * 0.06 + (charisma(hero.char) - 3) * 0.05
      + (rel.bond - 45) * 0.004 - rel.grievance * 0.004 + (conductOf(s) - 30) * 0.004
      - (hasTrait(a, "proud") ? 0.12 : 0) - (hasTrait(a, "stubborn") ? 0.1 : 0)
      + (hasTrait(a, "loyal") ? 0.12 : 0), 0.05, 0.95);
    const roll = typeof rng === "function" ? rng()
      : ((Math.imul((s.time + 1) ^ (a.id * 2654435761), 2246822519) >>> 0) % 10000) / 10000;
    if (c.kind === "theft" && c.stage === "done") {
      if (roll < p) {
        let returned = 0;
        for (const [k, n] of Object.entries(c.stolen?.food || {})) {
          const take = unstock(actorView(s, a), k, Math.ceil(n / 2));
          if (take) { stock(s, k, take); returned += take; }
        }
        for (const [k, n] of Object.entries(c.stolen?.items || {})) {
          const take = Math.min(Math.ceil(n / 2), a.inv[k] || 0);
          if (take) { a.inv[k] -= take; hero.inv[k] = (hero.inv[k] || 0) + take; returned += take; }
        }
        rel.grievance = clamp(rel.grievance - 5, 0, 100);
        cooldown(s, 72);
        return { ok: true, notes: [], outcome: "returned",
          msg: "You confront " + name + " and they hand back " + returned + " of what they took. The rest is gone." };
      }
      if (rel.bond < 35 || rel.grievance >= 55) {
        const note = desert(s, a, "will not be confronted and deserts with the stolen supplies.");
        cooldown(s);
        return { ok: true, notes: [], outcome: "deserted", msg: note };
      }
      rel.grievance = clamp(rel.grievance + 12, 0, 100);
      rel.bond = clamp(rel.bond - 10, 0, 100);
      cooldown(s, 72);
      return { ok: true, notes: [], outcome: "kept",
        msg: "You confront " + name + " and they keep the supplies anyway. The party saw it." };
    }
    if (roll < p) {
      rel.grievance = clamp(rel.grievance - 8, 0, 100);
      rel.bond = clamp(rel.bond - 3, 0, 100);
      rel.respect = clamp(rel.respect + 4, 0, 100);
      recordParty(s, "conduct", a, "The hero confronted " + name + " and the crisis eased.");
      cooldown(s, 72);
      return { ok: true, notes: [], outcome: "eased",
        msg: "You face " + name + " down and talk it through. The crisis eases, for now." };
    }
    rel.grievance = clamp(rel.grievance + 10, 0, 100);
    rel.bond = clamp(rel.bond - 8, 0, 100);
    s.crisis = { ...c, until: Math.min(c.until, s.time + 24), triedAt: s.time };
    return { ok: true, notes: [], outcome: "worse",
      msg: "The confrontation goes badly. " + name + " is closer to breaking, not further." };
  }
  return fail("Confront them, share supplies, or let it go.");
}

const WARNING_TEXT = {
  theft: a => actorName(a) + " has been eyeing the stores and counting shares aloud. Supplies may go missing — confront them, share, or let it go.",
  desertion: a => actorName(a) + " packs and repacks their bag and talks about the far side of the island. They may desert — confront them, share, or let them go.",
  mutiny: a => actorName(a) + " is gathering support against your leadership, openly now. A mutiny is coming — confront them, share, or let them go."
};

// Once a day, after the actors: deserters may return, a subsided warning
// clears, and the closest-to-breaking companion starts a warning. Fixed
// actor order; one crisis at a time; cooldowns keep extremes rare.
export function dailyExtremes(s, rng) {
  const notes = [];
  if (!s || s.over || !Array.isArray(s.actors) || s.actors.length < 2) return notes;
  for (const a of s.actors) {
    if (a.fate !== "deserted" || a.hp <= 0) continue;
    if (s.time - (a.fateAt ?? 0) < EXTREMES.returnAfter) continue;
    if (aliveActors(s).length >= PARTY_CAP) continue;
    const rel = relOf(a);
    if (conductOf(s) < 35 && rel.bond < 45) continue; // leadership has not improved
    const p = clamp(EXTREMES.returnChance + Math.max(0, conductOf(s) - 35) * 0.003
      + (rel.bond >= 60 ? 0.05 : 0), 0, 0.3);
    if (typeof rng === "function" && rng() < p) {
      a.fate = null; a.fateAt = null;
      a.x = heroOf(s).x; a.y = heroOf(s).y;
      const r = ensureRel(a, heroOf(s)?.char);
      r.grievance = Math.round(r.grievance / 2);
      r.bond = clamp(r.bond + 5, 0, 100);
      recordParty(s, "return", a, actorName(a) + " returned to the party.");
      notes.push(actorName(a) + " comes back to camp, pack on their back, and asks to rejoin. The party lets them.");
      break; // one return a day
    }
  }
  const c = activeCrisis(s);
  if (c && c.stage === "warning") {
    const a = actorById(s, c.actorId);
    const eased = !a || !isAlive(a) || (relOf(a).grievance < 35
      && conductOf(s) >= { theft: 35, desertion: 28, mutiny: 20 }[c.kind]);
    if (eased) {
      cooldown(s, 48);
      if (a && isAlive(a)) notes.push("The tension around " + actorName(a) + " eases. For now, the party holds.");
      return notes;
    }
    return notes;
  }
  if (c) return notes;
  if (s.crisis?.kind === "cooldown" && s.time < s.crisis.until) return notes;
  if (aliveActors(s).length < 2) return notes;
  let best = null;
  for (const a of aliveActors(s).slice(1)) {
    const kind = extremeKind(s, a);
    if (kind && (!best || extremeRisk(s, a) > extremeRisk(s, best.a))) best = { a, kind };
  }
  if (best) {
    s.crisis = { kind: best.kind, stage: "warning", actorId: best.a.id,
      since: s.time, until: s.time + EXTREMES.warnTicks, stolen: null };
    recordParty(s, "warning", best.a, WARNING_TEXT[best.kind](best.a));
    notes.push(WARNING_TEXT[best.kind](best.a));
  }
  return notes;
}
