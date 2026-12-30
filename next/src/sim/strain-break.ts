// Strain break / harmonise (rules/strain-break.ts): per-step watch
// on the host's strain. Sustained refusing strain breaks him —
// work dropped, pressure vented, suspicion up — while sustained
// calm harmonises head and voice until the strain pounds again.
// Called from sim/mind.ts before recovery eases the strain, the
// same place strain collapse is checked. No RNG: counters only,
// so replays stay identical. Events are the UI hooks; the notes
// beside them explain the mechanic in the feed.
import { addSuspicion } from "../rules/mind.ts";
import {
  BREAK_AFTER_STEPS, BREAK_AT, BREAK_SUSPICION, BREAK_VENT_TO,
  HARMONISE_AFTER_STEPS, HARMONISE_ENDS_AT, HARMONISE_UNDER, breakReady,
} from "../rules/strain-break.ts";
import { interruptAction } from "./actions.ts";
import type { SimEvent } from "./events.ts";
import type { ActorState, SimState } from "./state.ts";

function breakHost(state: SimState, hero: ActorState, events: SimEvent[]): void {
  const mind = hero.mind;
  interruptAction(hero, "stopped", events);
  hero.order = null;
  hero.task = null;
  mind.pending = null; // the thought he was about to act on is lost
  mind.strain = BREAK_VENT_TO;
  addSuspicion(mind, BREAK_SUSPICION);
  mind.strainWatch.highSteps = 0;
  mind.strainWatch.calmSteps = 0;
  mind.strainWatch.harmonised = false;
  mind.strainWatch.lastBreakStep = state.step;
  mind.strainWatch.breaks += 1;
  events.push({ type: "strainBreak", actor: hero.id, strain: mind.strain });
  events.push({
    type: "note", actor: hero.id,
    text: "His head breaks under the strain. He drops what he was doing and will not listen — leave him be and it will settle.",
  });
}

export function updateStrainBreak(state: SimState, hero: ActorState, events: SimEvent[]): void {
  if (hero.dead) return;
  const mind = hero.mind;
  const watch = mind.strainWatch;
  // Harmonise ends as soon as the strain pounds again.
  if (watch.harmonised && mind.strain >= HARMONISE_ENDS_AT) {
    watch.harmonised = false;
    watch.calmSteps = 0;
    events.push({
      type: "note", actor: hero.id,
      text: "The quiet in his head is gone. The strain is pounding again.",
    });
  }
  // Break watch: awake time at refusing strain. Sleep resets it —
  // he cannot break in his sleep; full strain there is collapse's.
  if (!hero.asleep && mind.strain >= BREAK_AT) {
    watch.highSteps += 1;
    watch.calmSteps = 0;
    if (watch.highSteps >= BREAK_AFTER_STEPS && breakReady(mind, state.step)) {
      breakHost(state, hero, events);
    }
    return;
  }
  watch.highSteps = 0;
  // Calm watch: time under a headache, awake or asleep. Rest is
  // the fastest road to harmonise, which is the point.
  if (mind.strain < HARMONISE_UNDER) {
    watch.calmSteps += 1;
    if (!watch.harmonised && watch.calmSteps >= HARMONISE_AFTER_STEPS) {
      watch.harmonised = true;
      events.push({ type: "harmonised", actor: hero.id });
      events.push({
        type: "note", actor: hero.id,
        text: "Head and voice settle into step. While it stays quiet, the strain heals faster.",
      });
    }
  } else {
    watch.calmSteps = 0;
  }
}
