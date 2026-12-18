// Hero autonomy builds: left alone he only ever raised a campfire. Once
// food, water and fire are covered he lays a roof over the camp, then a
// workbench, fetching the wood or stones first. Scores sit below food,
// water, fire and the wood pile, so a build never beats a need. Candidates
// only; party-decide ranks them. Pure: same state, same list.

import { BUILDINGS, canPayBuild } from "../rules/buildings.ts";
import { CAMP_RANGE } from "../rules/companions.ts";
import { daylightAtStep } from "../rules/weather.ts";
import { buildingsOf } from "./camp.ts";
import { notThoughtOf } from "./hunch.ts";
import type { Job, TargetOpts } from "./party-ai.ts";
import { campCentre, dist, jobForAct } from "./party-ai.ts";
import type { ActorState, SimState } from "./state.ts";

export const ROOF_SCORE = 52; // dusk adds ROOF_DUSK
export const ROOF_DUSK = 8;
export const BENCH_SCORE = 47;

const standsAtCamp = (state: SimState, kind: string, centre: { x: number; y: number }): boolean =>
  buildingsOf(state, kind).some((entity) => dist(entity, centre) <= CAMP_RANGE);

export function heroBuildJobs(state: SimState, actor: ActorState, leash: TargetOpts): Job[] {
  const out: Job[] = [];
  const add = (job: Job | null): void => { if (job) out.push(job); };
  const centre = campCentre(state, actor);
  const atCamp = dist(actor, centre) <= CAMP_RANGE;
  const daylight = daylightAtStep(state.step);

  // Build where the camp is, not where he happens to stand.
  const build = (act: string, score: number, why: string): void => {
    if (atCamp) add(jobForAct(state, actor, act, score, why));
    else add({ act: "goto", score, reason: `${why}: back to camp`, x: centre.x, y: centre.y });
  };
  // Fetch what the build is short of: wood from the trees, stones from the rocks.
  const supply = (recipe: Readonly<Record<string, number>>, score: number, why: string): boolean => {
    if (canPayBuild(actor.inv, recipe)) return true;
    const short = (item: string): boolean => !canPayBuild(actor.inv, { [item]: recipe[item] ?? 0 });
    if (short("wood")) add(jobForAct(state, actor, "chop", score - 1, `wood for ${why}`, leash));
    else if (short("stones")) add(jobForAct(state, actor, "gather", score - 1, `stones for ${why}`, leash));
    return false;
  };

  const roof = standsAtCamp(state, "shelter", centre);
  if (!roof && !notThoughtOf(state, actor, "shelter")) {
    const score = ROOF_SCORE + (daylight < 0.5 ? ROOF_DUSK : 0);
    if (supply(BUILDINGS.shelter?.make ?? {}, score, "a roof over the camp")) {
      build("shelter", score, "no roof over the camp");
    }
  }
  // A workbench once the roof stands, by day only.
  if (roof && daylight >= 0.5 && !standsAtCamp(state, "bench", centre) &&
      !notThoughtOf(state, actor, "bench")) {
    if (supply(BUILDINGS.bench?.make ?? {}, BENCH_SCORE, "a workbench")) {
      build("bench", BENCH_SCORE, "gear is made at a workbench");
    }
  }
  return out;
}
