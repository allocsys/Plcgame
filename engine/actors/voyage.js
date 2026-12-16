// The raft voyage (plan.md M2): departure is a party choice, not a teleport.
// Who boards is explicit (capacity by raft size: base 2, enlarged 3), who
// stays is named, supplies come out of the boarded packs, and each companion
// asked to sail answers for themselves — bond, grievance, conduct, mood,
// traits and the sea all count, so a storm departure can be refused and a
// devoted companion refuses to be left (or to leave the hero). The voyage
// itself is seeded: one roll against the odds, then, if she fails, one
// lost-at-sea roll per boarded actor in fixed actor order, so some can be
// lost while others wash back. A lone hero is the old launch exactly: same
// odds, same supplies, same two rolls, same words.
import { clamp } from "../core/util.js";
import { weatherOf } from "../core/weather.js";
import { MAX_LEVEL } from "../core/needs.js";
import { FOOD } from "../items/food.js";
import Items from "../items/items.js";
import { packSupplies, raftCapacity, raftLostOdds, raftOdds } from "../items/raft.js";
import { stock, unstock } from "../items/spoilage.js";
import { carried, setWater } from "../items/water.js";
import { actorName, actorView, aliveActors, heroOf, isAlive } from "./actor.js";
import { applyRelEvent, hasTrait, refusesToLeave, relOf } from "./bond.js";
import { conductOf, crisisLoyalty } from "./conduct.js";
import { handleDeath } from "./death.js";
import { recordParty } from "./party-log.js";
import { reactionLine } from "./react.js";
import { RAFT_GATHER, finishRaftEscape, raftBoarding } from "./rescue.js";
import { persuasionTerms } from "./talk.js";

const names = list => list.map(actorName).join(" and ");
const nearRaft = (s, a) => Math.abs(a.x - s.raft.x) + Math.abs(a.y - s.raft.y) <= RAFT_GATHER;

// What the boarded packs would put aboard at this supplies cap (0/2/4 of
// each kind): the dialog shows it, the odds use it, the launch spends it.
export function raftLoad(s, boarded, cap = 4) {
  let food = 0, water = 0;
  for (const a of boarded) {
    const p = packSupplies(a.inv, a.water, cap);
    food += p.food; water += p.water;
  }
  return { food: Math.min(cap, food), water: Math.min(cap, water),
    score: Math.min(cap, food) + Math.min(cap, water) };
}

// One companion's answer to "sail with me / sail without me". Returns
// { accept, counter, pAccept, reasons } and applies the refusal cost, like
// persuade(). Risk is the sea as they read it; escape itself pulls for it.
export function boardingConsent(s, companion, odds, heroBoarded, rng) {
  const risk = clamp(1 - odds, 0, 1);
  const { pull, resistance } = persuasionTerms(s, companion,
    { kind: "do", act: "launch", risk });
  let p = pull + 18 // a way off the island is its own argument
    + (conductOf(s) - 50) * 0.25 + crisisLoyalty(s, companion)
    - resistance - risk * risk * 35; // foul weather frightens quadratically
  if (!heroBoarded && refusesToLeave(companion)) p -= 40; // will not leave the hero
  if (heroBoarded && refusesToLeave(companion)) p += 6; // sailing together settles it
  const pAccept = clamp(0.55 + p / 90, 0.03, 0.97);
  const roll = typeof rng === "function" ? rng() : 0.5;
  const reasons = [];
  if (["storm", "thunder"].includes(weatherOf(s))) reasons.push("the sea is up");
  if (relOf(companion).grievance >= 25) reasons.push("old grievances are in the way");
  if (relOf(companion).bond >= 65) reasons.push("they trust the hero");
  if (crisisLoyalty(s, companion) > 0) reasons.push("the hero has earned this ask");
  if (hasTrait(companion, "cautious")) reasons.push("caution reads the surf first");
  if (!heroBoarded && refusesToLeave(companion)) reasons.push("they will not leave the hero behind");
  const accept = roll < pAccept, counter = !accept && roll < pAccept + 0.25;
  if (!accept) {
    applyRelEvent(companion, "refusal", counter ? 0.5 : 1);
    recordParty(s, "refuse", companion,
      actorName(companion) + " refused to sail on the raft.");
  }
  return { accept, counter, pAccept, roll, reasons };
}

// Validate a departure and ask the boarded companions. opts: { boarded: ids,
// supplies: cap 0..4 }. No ids with a party means "everyone, if that is
// unambiguous" — anyone left behind by accident refuses the launch and asks
// for the choice, so nobody is abandoned by a stray tap or an AI step.
// A refusal costs no time and no supplies: the raft stays on the sand.
export function planRaftLaunch(s, opts = {}, rng) {
  const fail = (msg, notes = []) => ({ ok: false, msg, notes, boarded: [], left: [] });
  if (!s?.raft || s.over) return fail("You have no raft. Assemble one on the shore from raft parts.");
  const alive = aliveActors(s), hero = heroOf(s), capacity = raftCapacity(s);
  const explicit = Array.isArray(opts.boarded);
  let boarded, left;
  if (explicit) {
    const wanted = [...new Set(opts.boarded)];
    boarded = alive.filter(a => wanted.includes(a.id));
    if (!boarded.length || boarded.length !== wanted.length)
      return fail("Choose who boards the raft.");
    if (boarded.length > capacity)
      return fail("The raft has room for " + capacity + ". Enlarge her, or choose who stays.");
    const away = boarded.filter(a => !nearRaft(s, a));
    if (away.length)
      return fail(actorName(away[0]) + " is not at the raft yet. Gather at the shore first.");
    left = alive.filter(a => !boarded.includes(a));
  } else if (alive.length === 1) {
    boarded = alive; left = [];
  } else {
    const here = alive.filter(a => nearRaft(s, a));
    if (here.length !== alive.length || alive.length > capacity)
      return fail("The raft has room for " + capacity + " of " + alive.length
        + ". Choose who boards and who stays" + (alive.length > capacity
          ? ", or enlarge the raft first." : " — gather everyone at the raft to sail together."));
    boarded = alive; left = [];
  }
  const notes = [];
  // A devoted companion who is here will not be left if there is room:
  // they climb aboard whatever the choice said. No room, and finishRaftEscape
  // has them held back on the sand at the usual cost.
  if (boarded.includes(hero)) for (const a of [...left])
    if (nearRaft(s, a) && refusesToLeave(a) && boarded.length < capacity) {
      boarded = alive.filter(x => boarded.includes(x) || x === a);
      left = alive.filter(x => !boarded.includes(x));
      notes.push(actorName(a) + " will not be left behind and climbs aboard.");
    }
  const cap = Number.isFinite(opts.supplies) ? clamp(Math.round(opts.supplies), 0, 4) : 4;
  const load = raftLoad(s, boarded, cap);
  const odds = raftOdds(s, { supplies: load.score, boarded: boarded.length });
  const lostOdds = raftLostOdds(s, { supplies: load.score });
  // Consent, in fixed actor order. One refusal holds the launch, and it
  // stands until time passes: a refusal spends no time, so without this
  // pressing Launch again would re-roll it (and stack its cost) until it
  // worked. The same ask at the same tick gets the same answer.
  const askKey = boarded.map(x => x.id).join(",") + ":" + cap;
  for (const a of boarded) {
    if (a === hero) continue;
    const no = s.raftNo;
    if (no && no.time === s.time && no.id === a.id && no.key === askKey) return fail(no.msg, no.notes);
    const ans = boardingConsent(s, a, odds, boarded.includes(hero), rng);
    if (!ans.accept) {
      const why = ans.reasons.length ? " (" + ans.reasons.join("; ") + ")" : "";
      const counter = ans.counter
        ? " They counter: wait for a calmer sea, a sounder hull, or more supplies aboard." : "";
      const line = reactionLine(s, a);
      const msg = actorName(a) + " refuses to sail" + why + "." + counter;
      const out = [...notes, ...(line ? [line] : [])];
      s.raftNo = { time: s.time, id: a.id, key: askKey, msg, notes: out };
      return fail(msg, out);
    }
  }
  return { ok: true, boarded, left, capacity, cap, load, odds, lostOdds,
    heroBoarded: boarded.includes(hero), notes };
}

// Supplies go aboard and are spent win or lose, out of the boarded packs in
// fixed actor order: ready food first, then clean water (the old rule).
export function takeRaftSupplies(s, plan) {
  let foodLeft = plan.load.food, waterLeft = plan.load.water;
  for (const a of plan.boarded) {
    const view = actorView(s, a);
    for (const k of FOOD.filter(k => !Items[k].eat.cooksTo)) {
      if (!foodLeft) break;
      foodLeft -= unstock(view, k, Math.min(foodLeft, a.inv[k] || 0));
    }
    if (waterLeft) {
      const w = carried(view), take = Math.min(waterLeft, w.clean);
      setWater(view, w.clean - take, w.dirty, w.risk);
      waterLeft -= take;
    }
  }
}

// Resolve the voyage after the launch ticks have passed (spend() in the act).
// roll/fateRolls were drawn before the ticks, as the old launch drew them:
// one success roll, then a lost roll per boarded actor if she failed.
export function resolveRaftVoyage(s, plan, roll, fateRolls) {
  const sea = weatherOf(s), notes = [...plan.notes];
  const boarded = plan.boarded.filter(isAlive); // the launch ticks can still hurt
  const lone = aliveActors(s).length === 1 && boarded.length === 1 && !plan.left.length;
  if (roll < plan.odds) {
    const fin = finishRaftEscape(s, boarded.map(a => a.id));
    notes.push(...fin.notes);
    if (lone) return { ok: true, notes, boarded, left: fin.left,
      msg: "You push the raft out through the surf and sail. Days later, a ship's lookout spots your sail. You are rescued!" };
    return { ok: true, notes, boarded, left: fin.left,
      msg: fin.heroBoarded
        ? "You push the raft out through the surf and sail"
          + (boarded.length > 1 ? " with " + names(boarded.filter(a => a !== heroOf(s))) : "")
          + ". Days later, a ship's lookout spots your sail. You are rescued!"
          + (fin.left.length ? " " + fin.left.map(id => actorName(s.actors.find(a => a.id === id))).join(" and ")
            + " watch from the shore." : "")
        : names(boarded) + " sail away on the raft. Days later, a ship finds them. You stay on the island." };
  }
  // She failed: each boarded actor is lost or washed back, fixed order.
  const lost = [], washed = [];
  boarded.forEach((a, i) => ((fateRolls[i] ?? 0.5) < plan.lostOdds ? lost : washed).push(a));
  const hullBefore = s.raft?.hull ?? 0;
  if (washed.length && s.raft) s.raft.hull -= 35;
  const broke = washed.length && (!s.raft || s.raft.hull <= 0);
  if (!washed.length || broke) s.raft = null;
  for (const a of washed) {
    a.wet = 100;
    a.warmth = Math.max(0, a.warmth - 20);
    a.hunger = Math.max(0, a.hunger - 15);
    a.thirst = Math.max(0, a.thirst - 15);
    if (a.injury < MAX_LEVEL) a.injury++;
  }
  if (broke && washed.length) stock(actorView(s, washed[0]), "planks", 2);
  // They all go down together: mark every loss first, so a companion who is
  // about to drown is never promoted to hero (and "You die" prints once).
  for (const a of lost) a.hp = 0;
  for (const a of lost)
    notes.push(...handleDeath(s, a, "lost at sea", { grave: false }));
  if (lone && lost.length)
    return { ok: false, notes, boarded, left: [], lost, washed,
      msg: "The sea takes the raft apart far from shore. You are lost at sea." };
  if (lone)
    return { ok: false, notes, boarded, left: [], lost, washed,
      msg: broke
        ? "The " + sea + " sea throws you back on the shore, hurt and soaked, and the raft breaks up. You salvage 2 planks from the wreckage."
        : "The " + sea + " sea throws you back on the shore, hurt and soaked, and the raft is battered (hull "
          + s.raft.hull + "/100). Mend it, stock up, and pick a calmer day." };
  const bits = [];
  if (lost.length) bits.push("The sea takes " + names(lost) + ".");
  if (washed.length) bits.push("The " + sea + " sea throws " + names(washed)
    + " back on the shore, hurt and soaked"
    + (broke ? ", and the raft breaks up. " + actorName(washed[0]) + " salvages 2 planks from the wreckage."
      : ", and the raft is battered (hull " + s.raft.hull + "/100)."));
  if (!bits.length) bits.push("The raft is gone, and nobody came back to the shore.");
  return { ok: false, notes, boarded, left: plan.left.map(a => a.id), lost, washed,
    msg: bits.join(" ") };
}

// Re-exported for the facade/tests: the boarding facts a dialog reads.
export { raftBoarding };
