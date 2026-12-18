// Foresight in play (todo #21): the extra jobs a far-sighted
// person puts on their own list. Gear before the work that needs
// it (a bow and arrows for hunting, a rod for fishing, at a
// workbench), and before a cold night firewood, a fire and a roof
// for everyone. Candidates only; party-decide ranks them with the
// rest. Pure: same state, same list. Low foresight returns nothing
// and reacts late, as before.

import { TENT_EXPAND, canPayBuild } from "../rules/buildings.ts";
import { CAMP_RANGE } from "../rules/companions.ts";
import { WOOD } from "../rules/fire.ts";
import {
  PLAN_BENCH, coldNightAhead, foresightOf, plans, ticksToNight,
} from "../rules/foresight.ts";
import { costMissing, itemDef } from "../rules/items.ts";
import { TOOLS, hasTool } from "../rules/tools.ts";
import { benchNear, buildingsOf } from "./camp.ts";
import { foodSourceJobs } from "./food-foresight.ts";
import { countOf } from "./inventory.ts";
import type { Job, TargetOpts } from "./party-ai.ts";
import { campCentre, dist, jobForAct, nearestLitFire } from "./party-ai.ts";
import type { ActorState, EntityState, SimState } from "./state.ts";

export interface ForeContext {
  foodShort: boolean;
  partySize: number;
  partyWood: number;
  leash: TargetOpts;
}

export const NIGHT_WOOD_PER_HEAD = 6; // firewood laid in per person
export const ARROW_STOCK = 3; // remake arrows below this (a batch is 3)
export const FIRE_LEAD_TICKS = 3; // light the fire this close to dark
const GEAR_SCORE = 55;

const recipeOf = (item: string): Record<string, number> | undefined =>
  TOOLS[item]?.make ?? itemDef(item)?.make;

function nearestBench(state: SimState, actor: ActorState): EntityState | null {
  let best: EntityState | null = null;
  let bestDist = Number.POSITIVE_INFINITY;
  for (const bench of buildingsOf(state, "bench")) {
    const d = dist(actor, bench);
    if (d < bestDist) { bestDist = d; best = bench; }
  }
  return best;
}

export function foresightJobs(
  state: SimState, actor: ActorState, ctx: ForeContext,
): Job[] {
  const foresight = foresightOf(actor);
  if (!plans(foresight)) return [];
  const out: Job[] = [];
  const add = (job: Job | null): void => { if (job) out.push(job); };
  const edge = (foresight - 3.5) * 2; // the wiser, the earlier it comes up

  // Gear made at the workbench: walk to it, or raise one first.
  const benchWork = (item: string, why: string): void => {
    const recipe = recipeOf(item);
    if (!recipe || costMissing(actor.inv, recipe).length) return;
    const score = GEAR_SCORE + (ctx.foodShort ? 4 : 0) + edge;
    if (benchNear(state, actor)) {
      add(jobForAct(state, actor, "make", score, why, { item }));
      return;
    }
    const bench = nearestBench(state, actor);
    if (bench) {
      add({ act: "goto", score, reason: `${why}: to the workbench`, x: bench.x, y: bench.y });
    } else if (foresight >= PLAN_BENCH) {
      add(jobForAct(state, actor, "bench", score - 3, `${why}: a workbench first`));
    }
  };
  if (!hasTool(actor.tools, "bow")) benchWork("bow", "a bow for the hunting ahead");
  else if (countOf(actor, "arrows") < ARROW_STOCK) benchWork("arrows", "arrows for the bow");
  if (!hasTool(actor.tools, "rod")) benchWork("rod", "a fishing rod for the fishing ahead");

  // A cold night ahead: wood, then a roof, then the fire before dark.
  if (coldNightAhead(state.seed, state.step, foresight)) {
    const why = "a cold night is coming";
    if (ctx.partyWood < ctx.partySize * NIGHT_WOOD_PER_HEAD) {
      add(jobForAct(state, actor, "chop", 68 + edge, `${why}: laying in firewood`, ctx.leash));
    }
    const centre = campCentre(state, actor);
    const roof = buildingsOf(state, "shelter")
      .filter((s) => dist(s, centre) <= CAMP_RANGE)
      .sort((a, b) => dist(a, centre) - dist(b, centre))[0];
    if (!roof) {
      add(jobForAct(state, actor, "shelter", 66 + edge, `${why}: a shelter first`));
    } else {
      const cost = TENT_EXPAND[roof.cap + 1];
      if (cost && ctx.partySize > roof.cap && canPayBuild(actor.inv, cost)) {
        add(jobForAct(state, actor, "expand", 64 + edge, `${why}: a wing on the tent`,
          { target: roof.id }));
      }
    }
    if (ticksToNight(state.step) <= FIRE_LEAD_TICKS && !nearestLitFire(state, actor) &&
        countOf(actor, "wood") >= WOOD.fire) {
      add(jobForAct(state, actor, "fire", 72 + edge, `${why}: a fire before dark`));
    }
  }
  // Local food running low: a new source, chosen to suit the person (todo #23).
  for (const job of foodSourceJobs(state, actor, ctx.partySize, foresight)) add(job);
  return out;
}
