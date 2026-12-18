// Jobs from food going off (todo #22): eat it sooner than fresh
// stock, cook / dry / salt raw food before it turns, collect what
// dried, stash a surplus in the pit and fetch it back when hungry
// with an empty pack. Candidates only; party-decide ranks them. What
// exists and the cooking skill decide which way raw food is saved.

import { STORE_CAP } from "../rules/buildings.ts";
import { CAMP_RANGE } from "../rules/companions.ts";
import { RACK_BATCH_MAX, cureSaltNeeded } from "../rules/escape.ts";
import {
  COLLECT_SCORE, COOK_OFF_SCORE, CURE_OFF_SCORE, DRY_OFF_SCORE, EAT_SOON_SCORE,
  RETRIEVE_BASE, RETRIEVE_BELOW, SPOIL_SOON, STASH_MIN, STASH_SCORE, fitsMeal,
} from "../rules/meals.ts";
import { buildingsOf, storedCount } from "./camp.ts";
import { actorSkillLevel } from "./context.ts";
import { countOf, foodName, rawCount } from "./inventory.ts";
import { portions } from "./meals.ts";
import type { Job } from "./party-ai.ts";
import { dist, jobForAct, nearestLitFire } from "./party-ai.ts";
import type { ActorState, EntityState, SimState } from "./state.ts";

function nearest(actor: ActorState, list: EntityState[]): EntityState | null {
  let best: EntityState | null = null;
  let bestDist = Number.POSITIVE_INFINITY;
  for (const entity of list) {
    const d = dist(actor, entity);
    if (d < bestDist) { bestDist = d; best = entity; }
  }
  return best;
}

export function mealJobs(state: SimState, actor: ActorState): Job[] {
  const out: Job[] = [];
  const add = (job: Job | null): void => { if (job) out.push(job); };
  const hunger = actor.needs.hunger;
  const ready = portions(state, actor);
  const off = ready.filter((p) => p.share >= SPOIL_SOON);
  const rawOff = portions(state, actor, true).filter((p) => p.share >= SPOIL_SOON);

  // Going off: eaten before fresh stock, even when only half empty,
  // as long as the bite is not wasted.
  const soon = off.find((p) => fitsMeal(hunger, p.item));
  if (soon) {
    add(jobForAct(state, actor, "eat", EAT_SOON_SCORE,
      `eating the ${foodName(soon.item)} before it spoils`, { item: soon.item }));
  }

  // Raw food going off is saved: cooked at a fire, hung on a rack,
  // or salted, whichever the camp offers (cooks cook best).
  if (rawOff.length) {
    const fire = nearestLitFire(state, actor);
    if (fire && dist(actor, fire) <= CAMP_RANGE) {
      add(jobForAct(state, actor, "cook",
        COOK_OFF_SCORE + actorSkillLevel(actor, "cooking") * 2,
        "raw food is going off: cooking it", { target: fire.id }));
    }
    const rack = nearest(actor, buildingsOf(state, "rack")
      .filter((r) => r.drying.length < RACK_BATCH_MAX));
    if (rack) {
      add(jobForAct(state, actor, "dry", DRY_OFF_SCORE,
        "raw food is going off: drying it", { target: rack.id }));
    }
    if (countOf(actor, "salt") >= cureSaltNeeded(rawCount(actor))) {
      add(jobForAct(state, actor, "cure", CURE_OFF_SCORE,
        "raw food is going off: salting it"));
    }
  }

  // Dried food waiting on a rack.
  const dry = nearest(actor, buildingsOf(state, "rack")
    .filter((r) => r.drying.some((b) => state.step >= b.doneStep)));
  if (dry) add(jobForAct(state, actor, "collect", COLLECT_SCORE, "dried food to collect", { target: dry.id }));

  // More going off than he can eat now: into the pit, which ages
  // food at half rate.
  const goingOff = [...off, ...rawOff].reduce((n, p) => n + countOf(actor, p.item), 0);
  if (!soon && goingOff >= STASH_MIN) {
    const pit = nearest(actor, buildingsOf(state, "storage")
      .filter((e) => storedCount(e) < STORE_CAP));
    if (pit) add(jobForAct(state, actor, "stash", STASH_SCORE, "food is going off: into the storage pit", { target: pit.id }));
  }

  // Hungry with nothing ready to eat: the pit before the bushes.
  if (hunger < RETRIEVE_BELOW && !ready.length) {
    const pit = nearest(actor, buildingsOf(state, "storage").filter((e) => storedCount(e) > 0));
    if (pit) {
      add(jobForAct(state, actor, "retrieve", RETRIEVE_BASE - hunger,
        "hungry: fetching stored food", { target: pit.id }));
    }
  }
  return out;
}
