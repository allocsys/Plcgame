// Wants come and go (FLOW-6b): a dream is fulfilled and replaced, a dream
// left unfed turns the host restless. Reads this step's events, so it runs every step. No RNG:
// same state and events, same answer. Only once he has been nudged (wants
// drawn), and only for a living host.

import { SKILL_MAX_LEVEL, skillLevelFromXp } from "../rules/actions.ts";
import { hasEffect } from "../rules/mood.ts";
import { STEPS_PER_DAY } from "../rules/time-scale.ts";
import { RENEW_DAYS, dreamDone, ignoredFor } from "../rules/want-life.ts";
import type { DreamFacts } from "../rules/want-life.ts";
import { WANT_LABEL, drawDream, matches } from "../rules/wants.ts";
import type { DreamId, Want } from "../rules/wants.ts";
import { isNightAtStep } from "../rules/weather.ts";
import type { SimEvent } from "./events.ts";
import { grantMood } from "./mood.ts";
import type { ActorState, SimState } from "./state.ts";
import { findEntity } from "./state.ts";

const note = (events: SimEvent[], actor: ActorState, text: string): void => {
  events.push({ type: "note", actor: actor.id, text });
};

const dreamOf = (hero: ActorState): Want | undefined => hero.mind.wants.find((w) => w.kind === "dream");

// Dream facts for this step: what he finished, and what stands in camp.
function factsOf(state: SimState, hero: ActorState, events: SimEvent[]): DreamFacts {
  const searched = events.some((e) => e.type === "actionCompleted" && e.actor === hero.id && e.action === "search"
    && e.target !== null && findEntity(state, e.target)?.kind === "site");
  return {
    craftLevel: Math.min(SKILL_MAX_LEVEL, skillLevelFromXp(hero.skillXp.crafting)),
    searched,
    lookoutStands: state.entities.some((e) => e.kind === "lookout"),
  };
}

// An act he finished for his dream feeds it.
function feed(state: SimState, hero: ActorState, events: SimEvent[]): void {
  const dream = dreamOf(hero);
  if (!dream) return;
  for (const e of events) {
    if (e.type !== "actionCompleted" || e.actor !== hero.id) continue;
    const kind = e.target === null ? null : findEntity(state, e.target)?.kind ?? null;
    const act = { t: e.action === "make" ? "make" : "do", action: e.action, targetKind: kind, recipe: null, night: isNightAtStep(state.step) };
    if (matches(dream, act)) hero.mind.wantLife.fed = state.step;
  }
}

export function updateWantLife(state: SimState, events: SimEvent[]): void {
  const hero = state.actors[0];
  if (!hero || hero.dead || state.parasite.adrift || hero.mind.wants.length === 0) return;
  const life = hero.mind.wantLife;
  if (life.fed === null) life.fed = state.step;
  feed(state, hero, events);
  const dream = dreamOf(hero);
  if (dream && dreamDone(dream.id as DreamId, factsOf(state, hero, events))) {
    hero.mind.wants = hero.mind.wants.filter((w) => w !== dream);
    life.done.push(dream.id as DreamId);
    life.renewAt = state.step + RENEW_DAYS * STEPS_PER_DAY;
    note(events, hero, `He has done what he dreamed of: ${WANT_LABEL[dream.id]}.`);
    grantMood(state, hero, "inspired", events);
  }
  if (life.renewAt !== null && state.step >= life.renewAt) {
    life.renewAt = null;
    const next = drawDream({ traits: hero.traits, background: hero.background, stats: hero.stats, seed: hero.id + life.done.length }, life.done);
    if (next && !dreamOf(hero)) {
      hero.mind.wants = [next, ...hero.mind.wants];
      life.fed = state.step;
      note(events, hero, `A new thing is on his mind: ${WANT_LABEL[next.id]}.`);
    }
  }
  if (state.step % STEPS_PER_DAY !== 0) return;
  const held = dreamOf(hero);
  if (held && ignoredFor(life, state.step) && !hasEffect(hero.effects, state.step, "restless")) {
    note(events, hero, `He grows restless: it has been days since he did anything about ${WANT_LABEL[held.id]}.`);
    grantMood(state, hero, "restless", events);
  }
}
