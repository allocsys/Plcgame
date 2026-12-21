// Raft launch in the sim (S6-T1 part B): plan and consent
// (old planRaftLaunch/boardingConsent) and the voyage itself
// (old resolveRaftVoyage). Numbers in rules/escape.ts; boat
// window and endings in sim/escape.ts.

import { clamp, refusesToLeave } from "../rules/bonds.ts";
import { crisisLoyalty, perceivedConduct } from "../rules/conduct.ts";
import {
  RAFT_GATHER, packSupplies, raftCapacity, raftLostOdds, raftOdds,
} from "../rules/escape.ts";
import { FOOD, itemDef } from "../rules/items.ts";
import { makeProposal, persuasionTerms } from "../rules/persuasion.ts";
import { weatherCodeAtStep } from "../rules/weather.ts";
import type { SimEvent } from "./events.ts";
import { dogBoardsAt, finishGame, markBoarded, names, raftEntity } from "./escape.ts";
import { addItem, countOf, removeItem } from "./inventory.ts";
import { grantMood } from "./mood.ts";
import { applyRelEvent, heroPerson, personOf } from "./relations.ts";
import { nextFloat } from "./rng.ts";
import type { ActorState, SimState } from "./state.ts";
import { heroOf, livingParty } from "./state.ts";

const note = (events: SimEvent[], actor: ActorState | null, text: string): void => {
  events.push({ type: "note", actor: actor?.id ?? null, text });
};
const distTo = (a: ActorState, x: number, y: number): number =>
  Math.abs(a.x - x) + Math.abs(a.y - y);

// ---- Raft launch: plan, consent, voyage ----
export interface LaunchPlan {
  boarded: ActorState[]; left: ActorState[]; capacity: number;
  cap: number; load: { food: number; water: number; score: number };
  odds: number; lostOdds: number; heroBoarded: boolean;
}
export function raftLoad(boarded: ActorState[], cap = 4):
  { food: number; water: number; score: number } {
  let food = 0;
  let water = 0;
  for (const a of boarded) {
    const p = packSupplies(a.inv, a.water.clean, cap);
    food += p.food;
    water += p.water;
  }
  food = Math.min(cap, food);
  water = Math.min(cap, water);
  return { food, water, score: food + water };
}

// One companion's answer to sailing (old boardingConsent).
function boardingConsent(state: SimState, companion: ActorState,
  odds: number, heroBoarded: boolean): { accept: boolean; counter: boolean; reasons: string[] } {
  const risk = clamp(1 - odds, 0, 1);
  const proposal = makeProposal("do", { act: "launch", risk });
  const { pull, resistance } = persuasionTerms({
    hero: heroPerson(state), companion: personOf(companion),
    rel: companion.rel, mood: companion.mood, needs: companion.needs,
    hurt: companion.injury + companion.illness, conduct: state.conduct,
    proposal: proposal as NonNullable<typeof proposal>,
    storm: ["storm", "thunder"].includes(weatherCodeAtStep(state.seed, state.step)),
  });
  let p = pull + 18 + (perceivedConduct(state.conduct) - 50) * 0.25 +
    crisisLoyalty(state.conduct, companion.rel, companion.traits) -
    resistance - risk * risk * 35;
  const devoted = refusesToLeave(companion.rel, companion.traits);
  if (!heroBoarded && devoted) p -= 40;
  if (heroBoarded && devoted) p += 6;
  const pAccept = clamp(0.55 + p / 90, 0.03, 0.97);
  const roll = nextFloat(state);
  const reasons: string[] = [];
  const weather = weatherCodeAtStep(state.seed, state.step);
  if (weather === "storm" || weather === "thunder") reasons.push("the sea is up");
  if (companion.rel.grievance >= 25) reasons.push("old grievances are in the way");
  if (companion.rel.bond >= 65) reasons.push("they trust the hero");
  if (companion.traits.includes("cautious")) reasons.push("caution reads the surf first");
  if (!heroBoarded && devoted) reasons.push("they will not leave the hero behind");
  const accept = roll < pAccept;
  const counter = !accept && roll < pAccept + 0.25;
  if (!accept) applyRelEvent(companion, "refusal", counter ? 0.5 : 1);
  return { accept, counter, reasons };
}

// Validate a departure and ask the boarded companions (old
// planRaftLaunch). No ids with a party means everyone, only
// when unambiguous. A refusal costs no time or supplies and
// stands for the same ask at the same step.
export function planLaunch(state: SimState,
  opts: { boarded?: number[]; supplies?: number; skipConsent?: boolean },
  events: SimEvent[]): { plan: LaunchPlan } | { reason: string } {
  const raft = raftEntity(state);
  if (!raft || state.escape.over) {
    return { reason: "You have no raft. Assemble one on the shore from raft parts." };
  }
  const alive = livingParty(state);
  const hero = heroOf(state);
  const capacity = raftCapacity(raft.size);
  let boarded: ActorState[];
  if (Array.isArray(opts.boarded)) {
    const wanted = [...new Set(opts.boarded)];
    boarded = alive.filter((a) => wanted.includes(a.id));
    if (!boarded.length || boarded.length !== wanted.length) {
      return { reason: "Choose who boards the raft." };
    }
    if (boarded.length > capacity) {
      return { reason: `The raft has room for ${capacity}. Enlarge her, or choose who stays.` };
    }
    const away = boarded.filter((a) => distTo(a, raft.x, raft.y) > RAFT_GATHER);
    if (away.length) {
      return { reason: `${(away[0] as ActorState).name} is not at the raft yet. Gather at the shore first.` };
    }
  } else if (alive.length === 1) {
    boarded = alive;
  } else {
    const here = alive.filter((a) => distTo(a, raft.x, raft.y) <= RAFT_GATHER);
    if (here.length !== alive.length || alive.length > capacity) {
      return { reason: `The raft has room for ${capacity} of ${alive.length}. ` +
        "Choose who boards and who stays" +
        (alive.length > capacity ? ", or enlarge the raft first."
          : " — gather everyone at the raft to sail together.") };
    }
    boarded = alive;
  }
  let left = alive.filter((a) => !boarded.includes(a));
  // A devoted companion here will not be left if there is room.
  if (hero && boarded.includes(hero)) {
    for (const a of [...left]) {
      if (distTo(a, raft.x, raft.y) <= RAFT_GATHER &&
        refusesToLeave(a.rel, a.traits) && boarded.length < capacity) {
        boarded = alive.filter((x) => boarded.includes(x) || x === a);
        left = alive.filter((x) => !boarded.includes(x));
        note(events, a, `${a.name} will not be left behind and climbs aboard.`);
      }
    }
  }
  const cap = opts.supplies !== undefined && Number.isFinite(opts.supplies)
    ? clamp(Math.round(opts.supplies), 0, 4) : 4;
  const load = raftLoad(boarded, cap);
  const weather = weatherCodeAtStep(state.seed, state.step);
  const odds = raftOdds({ weather, hull: raft.hull, size: raft.size,
    supplies: load.score, boarded: boarded.length });
  const askKey = `${boarded.map((a) => a.id).join(",")}:${cap}`;
  for (const a of boarded) {
    if (opts.skipConsent) break;
    if (a === hero) continue;
    const no = state.escape.raftNo;
    if (no && no.step === state.step && no.actorId === a.id && no.key === askKey) {
      return { reason: no.msg };
    }
    const ans = boardingConsent(state, a, odds, hero !== undefined && boarded.includes(hero));
    if (!ans.accept) {
      const why = ans.reasons.length ? ` (${ans.reasons.join("; ")})` : "";
      const counter = ans.counter
        ? " They counter: wait for a calmer sea, a sounder hull, or more supplies aboard." : "";
      const msg = `${a.name} refuses to sail${why}.${counter}`;
      state.escape.raftNo = { step: state.step, actorId: a.id, key: askKey, msg };
      return { reason: msg };
    }
  }
  return { plan: { boarded, left, capacity, cap, load, odds,
    lostOdds: raftLostOdds(weather, load.score),
    heroBoarded: hero !== undefined && boarded.includes(hero) } };
}

// Supplies go aboard and are spent win or lose, boarded packs
// in fixed actor order: ready food first, then clean water.
export function takeSupplies(state: SimState, plan: Pick<LaunchPlan, "load" | "boarded">, events: SimEvent[]): void {
  let foodLeft = plan.load.food;
  let waterLeft = plan.load.water;
  for (const a of plan.boarded) {
    for (const k of FOOD.filter((f) => !itemDef(f)?.eat?.cooksTo)) {
      if (!foodLeft) break;
      foodLeft -= removeItem(a, k, Math.min(foodLeft, countOf(a, k)), events, false);
    }
    if (waterLeft) {
      const take = Math.min(waterLeft, a.water.clean);
      a.water.clean -= take;
      waterLeft -= take;
    }
  }
}

// Resolve the voyage at launch completion (old
// resolveRaftVoyage): one roll against the odds, then a
// lost-at-sea roll per boarded actor if she fails.
export function resolveLaunch(state: SimState, plan: LaunchPlan,
  events: SimEvent[]): boolean {
  const raft = raftEntity(state);
  if (!raft) return false;
  const boarded = plan.boarded.filter((a) => !a.dead && a.fate !== "rescued");
  if (!boarded.length) return false;
  takeSupplies(state, { ...plan, boarded }, events);
  const weather = weatherCodeAtStep(state.seed, state.step);
  const roll = nextFloat(state);
  const hero = heroOf(state);
  if (roll < plan.odds) {
    const dog = plan.heroBoarded && dogBoardsAt(state, raft.x, raft.y);
    const left = markBoarded(state, boarded, events, "raft");
    state.entities = state.entities.filter((e) => e !== raft);
    if (plan.heroBoarded) {
      note(events, hero ?? null,
        "You push the raft out through the surf and sail" +
        (boarded.length > 1 ? ` with ${names(boarded.filter((a) => a !== hero))}` : "") +
        ". Days later, a ship's lookout spots your sail. You are rescued!" +
        (left.length ? ` ${names(left)} watch from the shore.` : ""));
      finishGame(state, "raft", "rescued by raft", dog, events);
    } else {
      note(events, null, `${names(boarded)} sail away on the raft. Days later, ` +
        "a ship finds them. You stay on the island.");
    }
    return true;
  }
  const lost: ActorState[] = [];
  const washed: ActorState[] = [];
  for (const a of boarded) {
    (nextFloat(state) < plan.lostOdds ? lost : washed).push(a);
  }
  if (washed.length) raft.hull -= 35;
  const broke = washed.length > 0 && raft.hull <= 0;
  if (!washed.length || broke) {
    state.entities = state.entities.filter((e) => e !== raft);
  }
  for (const a of washed) {
    a.wet = 100;
    a.needs.warmth = Math.max(0, a.needs.warmth - 20);
    a.needs.hunger = Math.max(0, a.needs.hunger - 15);
    a.needs.thirst = Math.max(0, a.needs.thirst - 15);
    if (a.injury < 3) a.injury += 1;
    grantMood(state, a, "sore", events);
    grantMood(state, a, "chilled", events);
  }
  if (broke && washed.length) {
    addItem(state, washed[0] as ActorState, "planks", 2, events);
  }
  for (const a of lost) {
    a.dead = true;
    a.deathCause = "lost at sea";
    a.asleep = false;
    a.action = null;
    a.order = null;
    events.push({ type: "actorDied", actor: a.id, cause: "unknown" });
    note(events, a, `The sea takes ${a.name}.`);
    for (const s of livingParty(state)) grantMood(state, s, "homesick", events);
  }
  if (washed.length) {
    note(events, washed[0] ?? null,
      `The ${weather} sea throws ${names(washed)} back on the shore, hurt and soaked` +
      (broke
        ? `, and the raft breaks up. ${(washed[0] as ActorState).name} salvages 2 planks from the wreckage.`
        : `, and the raft is battered (hull ${raft.hull}/100). Mend it, stock up, and pick a calmer day.`));
  }
  return false;
}

