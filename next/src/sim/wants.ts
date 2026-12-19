// Hero wants in the sim (FLOW-6a): the host's dream and fear shift how well
// a thought fits him (nudge.ts, revelation.ts) and how he leans when left
// alone (wantsPass, the last tilt on the hero's candidate list). Wants are
// drawn on the first nudge and kept on mind.wants; until then wantsOf draws
// the same pair on the fly, so a read never changes state. Pure apart from
// ensureWants: same state, same answer, no RNG.

import type { NudgeAct } from "../rules/mind.ts";
import { grudgeFit } from "../rules/want-life.ts";
import { LEAN_CEILING, adjustFit, drawWants, leanOf } from "../rules/wants.ts";
import type { Want, WantAct } from "../rules/wants.ts";
import { isNightAtStep } from "../rules/weather.ts";
import type { Job } from "./party-ai.ts";
import type { ActorState, SimState } from "./state.ts";
import { findEntity } from "./state.ts";

export function wantsOf(actor: ActorState): Want[] {
  return actor.mind.wants.length > 0 ? actor.mind.wants : drawWants({
    traits: actor.traits, background: actor.background, stats: actor.stats, seed: actor.id,
  });
}

// Keep the draw once he is first nudged, before a Gift can change his stats.
export function ensureWants(actor: ActorState): void {
  if (actor.mind.wants.length === 0) actor.mind.wants = wantsOf(actor);
}

export function wantActOf(state: SimState, act: NudgeAct): WantAct {
  const named = act.t === "do" || act.t === "suggest";
  const target = named ? act.target : null;
  const entity = target === null ? undefined : findEntity(state, target);
  return {
    t: act.t, action: named ? act.action : null, targetKind: entity?.kind ?? null,
    recipe: act.t === "make" ? act.recipe : null, night: isNightAtStep(state.step),
    who: act.t === "suggest" ? act.who : null,
  };
}

// His own idea of a nudge, moved by his wants (the host only).
export function wantFit(state: SimState, actor: ActorState, act: NudgeAct, fit: number): number {
  if (actor.id !== state.actors[0]?.id) return fit;
  const wantAct = wantActOf(state, act);
  return grudgeFit(actor.mind.wantLife.grudge, wantAct, adjustFit(wantsOf(actor), wantAct, fit));
}

// Left alone he leans toward his dream and away from his fear: routine
// work only, never needs, urgent jobs or orders.
export function wantsPass(state: SimState, actor: ActorState, jobs: Job[], isHero: boolean): Job[] {
  if (!isHero) return jobs;
  const wants = wantsOf(actor);
  const night = isNightAtStep(state.step);
  return jobs.map((job) => {
    if (job.ordered || job.score >= LEAN_CEILING) return job;
    const t = job.act === "make" ? "make" : job.act === "goto" || job.act === "wait" || job.act === "sleep" ? "stay" : "do";
    const delta = leanOf(wants, { t, action: job.act, targetKind: null, recipe: job.item ?? null, night });
    return delta === 0 ? job : { ...job, score: job.score + delta };
  });
}
