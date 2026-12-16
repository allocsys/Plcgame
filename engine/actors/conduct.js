// Leadership conduct (plan.md L1) and rationing (M5): one saved party
// conduct score (0 selfish .. 100 selfless, starts 50) that moves slowly,
// driven by what the hero does, not what is said. Each companion judges by
// their own traits through a per-companion grievance (rel.grievance, bond.js).
// Necessity is not selfishness: a justified choice (the hero is sickest, or
// the only one who can do the job) costs nothing. Charisma can mask conduct
// for a while: companions react to the perceived conduct, so the grievance
// and bond hit of a selfish act is scaled down by the mask (#178). Exposure
// removes that shield going forward — it is not a second, retroactive
// penalty for the acts the mask covered. Extreme outcomes
// (desertion, theft, mutiny) are L3, after C6 — thresholds are exposed here.
// All numbers are untuned starting values; rolls are seeded by the caller.
import { clamp } from "../core/util.js";
import { dayNum } from "../core/clock.js";
import { aliveActors, heroOf, isAlive } from "./actor.js";
import { applyRelEvent, charisma, ensureRel, hasTrait, relOf } from "./bond.js";
import { recordParty } from "./party-log.js";

export const CONDUCT_START = 50;
export const RATIONS = ["equal", "need", "heroFirst"];
// Conduct events: score delta, and whether companions read it as favoritism
// (fair-minded judges hardest) or as an order (proud judges hardest).
export const CONDUCT_EVENTS = {
  rationHeroFirst: { d: -3, favoritism: true }, rationEqual: { d: 1 }, rationNeed: { d: 2 },
  riskyJobSelf: { d: 3 }, riskyJobCompanion: { d: -3, order: true },
  restSelfFirst: { d: -2, favoritism: true }, restCompanionFirst: { d: 2 },
  healSelfFirst: { d: -2, favoritism: true }, healCompanionFirst: { d: 3 },
  feedSelfFirst: { d: -2, favoritism: true }, feedCompanionFirst: { d: 3 },
  promiseKept: { d: 3 }, promiseBroken: { d: -5 }, leftBehind: { d: -12 },
  shareLoot: { d: 3 }, hoardLoot: { d: -4, favoritism: true }, rescueCompanion: { d: 6 }
};

export const cleanConduct = v => {
  const o = v && typeof v === "object" ? v : {};
  const num = (x, d, hi = 100) => Number.isFinite(x) ? clamp(Math.round(x * 10) / 10, 0, hi) : d;
  return { score: num(o.score, CONDUCT_START), masked: num(o.masked, 0, 40),
    exposures: Number.isInteger(o.exposures) && o.exposures > 0 ? Math.min(o.exposures, 999) : 0,
    // A ration policy changed but not yet judged at a shared meal (#176).
    pending: RATIONS.includes(o.pending) ? o.pending : null,
    // The policy pending replaced (#194): a fair-policy bonus is reform,
    // judged only when switching away from heroFirst.
    pendingFrom: RATIONS.includes(o.pendingFrom) ? o.pendingFrom : null,
    // Last in-game day a fair-policy bonus was judged (#176 reopened):
    // toggling + one meal each time cannot farm it more than once a day.
    policyDay: Number.isInteger(o.policyDay) && o.policyDay >= 0 ? o.policyDay : -1,
    // heroFirst has cost conduct and not yet been made up for: only then is
    // switching away from it reform. Absent unless true.
    ...(o.owed === true ? { owed: true } : {}) };
};
export const cleanRation = v => RATIONS.includes(v) ? v : "equal";
export function ensureConduct(s) {
  if (!s.conduct || typeof s.conduct !== "object") s.conduct = cleanConduct(null);
  const clean = cleanConduct(s.conduct); // hand-built states may lack fields
  for (const k of ["score", "masked", "exposures", "pending", "pendingFrom", "policyDay"])
    if (s.conduct[k] === undefined || (k === "pending" && !RATIONS.includes(s.conduct.pending))
        || (k === "pendingFrom" && !RATIONS.includes(s.conduct.pendingFrom))
        || (k === "policyDay" && !(Number.isInteger(s.conduct.policyDay) && s.conduct.policyDay >= -1)))
      s.conduct[k] = clean[k];
  if (!RATIONS.includes(s.ration)) s.ration = "equal";
  return s.conduct;
}
export const conductOf = s => cleanConduct(s?.conduct).score;
// What companions currently believe: charisma's mask sits on top of the truth.
export const perceivedConduct = s => clamp(conductOf(s) + cleanConduct(s?.conduct).masked, 0, 100);
export const conductLabel = s => {
  const p = perceivedConduct(s);
  return p >= 70 ? "selfless" : p >= 55 ? "fair" : p >= 40 ? "rough" : p >= 25 ? "selfish" : "tyrannical";
};
// L3 thresholds (extremes.js judges each companion against these).
export const conductRisk = s => ({ theft: conductOf(s) < 30, desertion: conductOf(s) < 20,
  mutiny: conductOf(s) < 12, crisisLoyalty: conductOf(s) >= 70 });

// The other extreme (L3): a selfless hero is backed in a crisis. The bonus
// (persuasion pull points) needs both the conduct and this companion's bond;
// a loyal companion adds a little more. Zero at ordinary conduct, so lone
// and fair-party play are untouched.
export function crisisLoyalty(s, companion) {
  const score = conductOf(s), rel = relOf(companion);
  if (score < 70 || rel.bond < 55) return 0;
  return clamp((score - 70) * 0.35 + (rel.bond - 55) * 0.12
    + (hasTrait(companion, "loyal") ? 4 : 0), 0, 14);
}

// Necessity check: is this apparently selfish choice justified by the facts?
// ctx may carry heroNeed/compNeed (the need being served, lower is worse),
// heroWorst (hero is sickest/hurt worst), heroOnly (only the hero can do the
// job: fish, signal, fight), emergency. Returns true when it costs nothing.
export function justified(kind, ctx = {}) {
  if (ctx.emergency || ctx.heroOnly) return true;
  if (["healSelfFirst", "feedSelfFirst", "restSelfFirst", "rationHeroFirst"].includes(kind)) {
    if (ctx.heroWorst) return true;
    if (Number.isFinite(ctx.heroNeed) && Number.isFinite(ctx.compNeed) && ctx.heroNeed <= ctx.compNeed) return true;
  }
  return false;
}

// How hard one companion judges an event, by traits. Pragmatic forgives
// selfishness that works (ctx.worked); loyal forgives longer; fair-minded
// hates favoritism; proud resents orders.
export function grievanceFactor(companion, kind, ctx = {}) {
  const def = CONDUCT_EVENTS[kind];
  if (!def) return 0;
  let f = 1;
  if (def.favoritism && hasTrait(companion, "fairMinded")) f *= 1.6;
  if (def.order && hasTrait(companion, "proud")) f *= 1.5;
  if (hasTrait(companion, "pragmatic")) f *= ctx.worked ? 0.4 : 0.7;
  if (hasTrait(companion, "loyal")) f *= 0.5;
  if (hasTrait(companion, "wary")) f *= 1.2;
  return f;
}

// How much of a selfish act charisma hides from companions right now, 0..0.6.
// Once the mask has been exposed it never shields again (#178): they have
// seen through the fine words, so later acts are judged as they are.
const maskShareOf = s => cleanConduct(s?.conduct).exposures > 0 ? 0
  : clamp((charisma(heroOf(s)?.char) - 3) * 0.3, 0, 0.6);

// Record one conduct event. Moves the score slowly (one event, capped),
// raises or amends each affected companion's grievance (ctx.companion limits
// it to one; default every living companion, fixed actor order), and drifts
// bond a little. A justified selfish choice costs nothing at all. The score
// is the truth and always moves in full; companions react to perceived
// conduct, so a selfish act's grievance/bond hit is scaled by (1 - mask)
// while the mask lasts (#178). Returns { delta, justified, grievance }.
export function recordConduct(s, kind, ctx = {}) {
  const def = CONDUCT_EVENTS[kind];
  if (!s || !def) return { delta: 0, justified: false, grievance: [] };
  const conduct = ensureConduct(s);
  if (def.d < 0 && justified(kind, ctx)) return { delta: 0, justified: true, grievance: [] };
  const labelBefore = conductLabel(s);
  const delta = clamp(def.d, -12, 6);
  conduct.score = clamp(conduct.score + delta, 0, 100);
  const maskShare = delta < 0 ? maskShareOf(s) : 0;
  if (delta < 0) // good words hide some of it, for a while
    conduct.masked = clamp(conduct.masked - delta * maskShare, 0, 40);
  else conduct.masked = clamp(conduct.masked - delta * 0.5, 0, 40); // honest dealing burns the mask off
  const felt = delta * (1 - maskShare); // what companions actually feel of it
  const targets = ctx.targets ? ctx.targets : ctx.companion ? [ctx.companion] : aliveActors(s).slice(1);
  const grievance = [];
  for (const c of targets) {
    if (!isAlive(c) || c === heroOf(s)) continue;
    const rel = ensureRel(c, heroOf(s)?.char), before = rel.grievance;
    if (delta < 0) rel.grievance = clamp(rel.grievance - felt * 1.4 * grievanceFactor(c, kind, ctx), 0, 100);
    else rel.grievance = clamp(rel.grievance - delta * (hasTrait(c, "loyal") ? 2.2 : 1.4), 0, 100);
    rel.bond = clamp(rel.bond + felt * 0.35, 0, 100); // the lagging drift, a little at a time
    grievance.push({ id: c.id, delta: rel.grievance - before });
  }
  if (kind === "promiseKept") for (const c of targets) if (isAlive(c)) applyRelEvent(c, "promiseKept", 0.5);
  if (kind === "promiseBroken") for (const c of targets) if (isAlive(c)) applyRelEvent(c, "brokenPromise", 0.5 * (1 - maskShare));
  if (kind === "leftBehind") for (const c of targets) if (isAlive(c)) applyRelEvent(c, "leftBehind", 0.5 * (1 - maskShare));
  // Turning points are party memory (L2): the read crossing a band, and the
  // big single acts, are journalled; routine drift is not.
  const labelAfter = conductLabel(s);
  if (labelAfter !== labelBefore)
    recordParty(s, "conduct", null, "The party now reads the hero as " + labelAfter + ".");
  else if (["promiseBroken", "leftBehind", "rescueCompanion"].includes(kind))
    recordParty(s, "conduct", null, { promiseBroken: "A promise to the party was broken.",
      leftBehind: "Someone was left behind.", rescueCompanion: "The hero put the party first." }[kind]);
  return { delta, justified: false, grievance };
}

// Grievance decays with time and amends; called per tick for companions.
// Loyal companions let go faster. Returns nothing; lone hero untouched.
export function decayGrievance(s) {
  for (const c of aliveActors(s).slice(1)) {
    const rel = ensureRel(c, heroOf(s)?.char);
    if (rel.grievance > 0) rel.grievance = clamp(rel.grievance - (hasTrait(c, "loyal") ? 0.02 : 0.01), 0, 100);
  }
}

// Exposure: a logic check or an event sees through the mask. Chance rises
// with how much is masked and the sharpest companion's intelligence; on
// exposure the mask goes and never shields again (maskShareOf). Exposure
// itself moves no bond or grievance: the masked acts were already felt at
// their perceived weight, and re-penalizing them would charge twice (#178).
// Seeded by the caller.
export function exposureCheck(s, rng) {
  const conduct = ensureConduct(s);
  if (!conduct.masked || typeof rng !== "function") return { exposed: false, drop: 0 };
  const sharpest = Math.max(3, ...aliveActors(s).slice(1).map(c => c.char?.int ?? 3));
  const p = clamp(conduct.masked / 60 + (sharpest - 3) * 0.03, 0, 0.8);
  if (rng() >= p) return { exposed: false, drop: 0, p };
  const drop = Math.round(conduct.masked); // how much cover was lost, not a bond hit
  conduct.masked = 0; conduct.exposures++;
  recordParty(s, "conduct", null, "Fine words stopped covering selfish shares; from now on they judge what they see.");
  return { exposed: true, drop, p };
}

// ---- M5 rationing ----
// Set the sharing policy. Companions may object (returned, by bond and
// grievance); the policy itself is the hero's to set. Declaring a policy is
// words, not conduct: it is only remembered as pending and judged once, at
// the next meal actually shared under it (applyRation). Toggling policies
// with no meal in between therefore farms nothing — only the policy in
// force at the meal counts (#176).
export function setRation(s, policy) {
  if (!s || !RATIONS.includes(policy)) return null;
  const conduct = ensureConduct(s);
  const changed = s.ration !== policy, from = s.ration;
  s.ration = policy;
  const objectors = aliveActors(s).slice(1)
    .filter(c => policy === "heroFirst" && (relOf(c).bond < 55 || relOf(c).grievance > 20 || hasTrait(c, "fairMinded")))
    .map(c => c.id);
  if (changed && aliveActors(s).length > 1) { conduct.pending = policy; conduct.pendingFrom = from; }
  return { policy, objectors };
}

// Share `total` units of food/water out to the living party under the policy.
// needKind is "hunger" or "thirst" (lower need value = worse off). Integer
// shares sum to total, largest remainder first, ties in fixed actor order.
// heroFirst: the hero takes up to double an equal share (or their need),
// the rest splits equally. This is where the policy is applied whenever
// food or water is shared; the planner branch calls it per meal.
export function shareOut(s, total, needKind = "hunger") {
  const party = aliveActors(s), n = Math.max(0, Math.floor(total) || 0);
  if (!party.length) return [];
  const weights = party.map((a, i) => {
    if (s?.ration === "need") return Math.max(5, 105 - (Number.isFinite(a[needKind]) ? a[needKind] : 80));
    if (s?.ration === "heroFirst") return i === 0 ? 2 : 1;
    return 1;
  });
  const wsum = weights.reduce((a, b) => a + b, 0);
  const raw = weights.map(w => n * w / wsum), shares = raw.map(Math.floor);
  let left = n - shares.reduce((a, b) => a + b, 0);
  const order = raw.map((r, i) => [r - shares[i], i]).sort((a, b) => b[0] - a[0] || a[1] - b[1]);
  for (const [, i] of order) { if (!left) break; shares[i]++; left--; }
  return party.map((a, i) => ({ id: a.id, share: shares[i] }));
}

// Apply a sharing: shares plus the relation/mood fallout. A companion left
// short under heroFirst while hungry resents it (unless justified: the hero
// is worse off); a fair share at a shared meal warms bond. Companions may
// ignore the policy (take more) when bond is low and grievance high —
// rolled per companion in fixed order with the caller's rng.
//
// Conduct is judged per meal, not per companion (#177): the score moves
// once, while grievance and bond land on each companion who was shorted.
// Justification uses the needs as they were when the meal began —
// opts.heroNeed / opts.compNeeds (by actor id), captured by doAct before
// the hero ate or drank (#175); direct callers omit them and current needs
// are read. A pending policy change (setRation) is judged here, once, at
// this first shared meal under it (#176).
export function applyRation(s, total, needKind = "hunger", rng, opts = {}) {
  const shares = shareOut(s, total, needKind), party = aliveActors(s), hero = heroOf(s);
  // Nothing to share is not a shared meal (#179): no pending-policy
  // judgement, no relation or conduct effects, no ignore roll.
  if (!(total > 0)) return { shares, ignored: [] };
  const heroNeed = Number.isFinite(opts.heroNeed) ? opts.heroNeed : hero?.[needKind];
  const needOf = c => Number.isFinite(opts.compNeeds?.[c.id]) ? opts.compNeeds[c.id]
    : Number.isFinite(c[needKind]) ? c[needKind] : 80;
  const shareOf = c => shares.find(x => x.id === c.id)?.share || 0;
  const companions = party.slice(1);
  // The pending policy is spent at this meal if food/water actually went
  // out: a companion got a share, or the hero took under heroFirst (the
  // selfish case is judged even when nobody else got anything).
  const conduct = ensureConduct(s);
  if (conduct.pending && conduct.pending !== s.ration) { conduct.pending = null; conduct.pendingFrom = null; } // superseded
  if (conduct.pending && total > 0 && companions.length
      && (conduct.pending === "heroFirst" || companions.some(c => shareOf(c) > 0))) {
    const pending = conduct.pending, pendingFrom = conduct.pendingFrom;
    conduct.pending = null; conduct.pendingFrom = null;
    // The heroFirst penalty is judged every time — a toggle must not dodge
    // it. A fair-policy bonus is reform, not routine: judged only when
    // switching away from heroFirst, and at most once per in-game day, so
    // alternating need/equal with a meal a day farms nothing (#176, #194).
    const today = dayNum(s.time);
    if (pending === "heroFirst" || (pendingFrom === "heroFirst" && conduct.owed && conduct.policyDay !== today)) {
      if (pending !== "heroFirst") { conduct.policyDay = today; delete conduct.owed; }
      const res = recordConduct(s, pending === "heroFirst" ? "rationHeroFirst" : pending === "need" ? "rationNeed" : "rationEqual",
        { heroNeed, compNeed: Math.min(...companions.map(needOf)) });
      if (pending === "heroFirst" && res.delta < 0) conduct.owed = true;
    }
  }
  // opts.ateFirst: the hero ate before the shares went out, which is
  // judged even when rounding makes the shares look equal.
  const shorted = s.ration === "heroFirst"
    ? companions.filter(c => needOf(c) < 40 && (shareOf(c) < (shares[0]?.share || 0) || opts.ateFirst))
    : [];
  const unjustified = shorted.filter(c => !justified("feedSelfFirst", { heroNeed, compNeed: needOf(c) }));
  if (unjustified.length) {
    const res = recordConduct(s, "feedSelfFirst", { targets: unjustified, heroNeed, compNeed: Math.min(...unjustified.map(needOf)) });
    if (res.delta < 0) conduct.owed = true;
  }
  const ignored = [];
  for (const c of companions) {
    if (!unjustified.includes(c) && shareOf(c) > 0) applyRelEvent(c, "sharedMeal", 0.5);
    const rel = relOf(c);
    const pIgnore = clamp((45 - rel.bond) / 150 + rel.grievance / 200 - (hasTrait(c, "loyal") ? 0.1 : 0), 0, 0.6);
    if (typeof rng === "function" && pIgnore > 0 && rng() < pIgnore) ignored.push(c.id);
  }
  return { shares, ignored };
}
