// Feeding (plan.md 8c, P7e-3): the voice grows on strong feelings. Each
// step this reads the events and finds what the host or his people just
// went through: danger wakes or breaks off the host (fear), a companion
// dying (grief), an illness easing (relief), a new companion (joy). One
// feeling per step, the strongest. The numbers live in rules/feeding.ts.
// No RNG here.
import { feedBase, feedXp } from "../rules/feeding.ts";
import type { Emotion } from "../rules/feeding.ts";
import { dayAtStep } from "../rules/time-scale.ts";
import type { SimEvent } from "./events.ts";
import { earnXp } from "./parasite.ts";
import type { SimState } from "./state.ts";

// The feeling an event stirs in this host, or null.
export function emotionOf(event: SimEvent, host: number): Emotion | null {
  switch (event.type) {
    case "woke": return event.actor === host && event.reason === "danger" ? "fear" : null;
    case "actionInterrupted": return event.actor === host && event.reason === "danger" ? "fear" : null;
    case "actorDied": return event.actor !== host ? "grief" : null;
    case "illnessEased": return event.actor === host ? "relief" : null;
    case "companionJoined": return "joy";
    default: return null;
  }
}

export function updateFeeding(state: SimState, events: SimEvent[]): void {
  const host = state.actors[0];
  const parasite = state.parasite;
  if (!host || host.dead || parasite.adrift) return;
  let best: Emotion | null = null;
  for (const event of events) {
    const feeling = emotionOf(event, host.id);
    if (feeling && (best === null || feedBase(feeling) > feedBase(best))) best = feeling;
  }
  if (!best) return;
  const day = dayAtStep(state.step);
  if (parasite.fedDay !== day) {
    parasite.fedDay = day;
    parasite.fedCount = 0;
  }
  const gain = feedXp(best, parasite.fedCount, host.mood);
  parasite.fedCount += 1;
  if (gain > 0) earnXp(state, gain, events);
}
