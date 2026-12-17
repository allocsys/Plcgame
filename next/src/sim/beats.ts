// Beat scheduler and effects (plan.md 6.8, S5-T1): pending beats
// live in plain sim state and fire on the sim clock -- at their
// step, at dawn/dusk, or when a big event / discovery / ship
// trigger lands in the same step. The director only ever asks
// (rules/beats.ts bounds the ask); every effect below is the
// engine's, applied through the same helpers play uses, and
// announced as events. Nothing here awaits anything: a slow or
// absent director simply means fewer scheduleBeats commands.

import { animalAct } from "../rules/animals.ts";
import type { ArrivalKind } from "../rules/companions.ts";
import { STOCKS, stockAvailable } from "../rules/entities.ts";
import { itemDef } from "../rules/items.ts";
import { passable, tileAt } from "../rules/terrain.ts";
import { dayAtStep } from "../rules/time-scale.ts";
import {
  JOURNAL_CAP, MAX_NARRATION_CHARS, MAX_PENDING_BEATS, cleanNarrationText,
  omenText, startDirector, validateBeats,
} from "../rules/beats.ts";
import type { BeatTriggerKind, ScheduledBeat } from "../rules/beats.ts";
import { rollArrival } from "./companions.ts";
import type { SimEvent } from "./events.ts";
import { addItem } from "./inventory.ts";
import type { SimState } from "./state.ts";
import { allocateId, heroOf, livingParty, makeEntity } from "./state.ts";

function ensureDirector(state: SimState): void {
  if (!state.director) state.director = startDirector();
}

export function pushJournal(state: SimState, text: string, source: string): void {
  ensureDirector(state);
  const clean = text.slice(0, MAX_NARRATION_CHARS);
  state.director.journal.push({
    step: state.step, day: dayAtStep(state.step), text: clean, source,
  });
  if (state.director.journal.length > JOURNAL_CAP) {
    state.director.journal.splice(0, state.director.journal.length - JOURNAL_CAP);
  }
}

// scheduleBeats command: re-validate in the sim even though the
// director layer already did -- a command stream is the only way
// in, and malformed beats drop with an event, never a crash.
export function applyScheduleBeats(
  state: SimState, raw: unknown, source: string | undefined, events: SimEvent[],
): void {
  ensureDirector(state);
  const { beats, dropped } = validateBeats(raw, {
    step: state.step, source: source ?? "director",
    newcomerWaiting: state.newcomer !== null,
  });
  for (const drop of dropped) {
    events.push({ type: "beatDropped", kind: drop.kind, reason: drop.reason });
  }
  for (const beat of beats) {
    if (state.director.beats.length >= MAX_PENDING_BEATS) {
      events.push({ type: "beatDropped", kind: beat.kind, reason: "too many pending beats" });
      continue;
    }
    // A reused id gets a deterministic suffix from state, so the
    // command stream still replays bit-identically.
    while (state.director.beats.some((pending) => pending.id === beat.id)) {
      beat.id = `${beat.id}-${state.director.nextBeat}`;
      state.director.nextBeat += 1;
    }
    state.director.beats.push(beat);
    events.push({ type: "beatScheduled", beatId: beat.id, kind: beat.kind });
  }
}

// directorCall command: claim the dawn or big-event slot for
// today. Counters are day-stamped in state; a new day reads as
// zero, so an unused reserve never carries over (plan.md 6.8).
export function applyDirectorCall(
  state: SimState, slot: "dawn" | "event", events: SimEvent[],
): void {
  ensureDirector(state);
  const day = dayAtStep(state.step);
  const director = state.director;
  if (director.callDay !== day) {
    director.callDay = day;
    director.dawnCalls = 0;
    director.eventCalls = 0;
    director.dawnOpen = false;
    director.eventOpen = false;
  }
  const used = slot === "dawn" ? director.dawnCalls : director.eventCalls;
  if (used >= 1 || director.dawnCalls + director.eventCalls >= 2) {
    events.push({
      type: "commandRejected", actor: null, commandKind: "directorCall",
      reason: `the ${slot} director call for day ${day} is already used`,
    });
    return;
  }
  if (slot === "dawn") {
    director.dawnCalls += 1;
    director.dawnOpen = true;
  } else {
    director.eventCalls += 1;
    director.eventOpen = true;
  }
  events.push({ type: "directorCall", slot, day });
}

// directorSettle command: the slot's answer (or its fallback) is
// in the command stream, so a reload need not cover it.
export function applyDirectorSettle(state: SimState, slot: "dawn" | "event"): void {
  ensureDirector(state);
  if (slot === "dawn") state.director.dawnOpen = false;
  else if (slot === "event") state.director.eventOpen = false;
}

export function applyNarrate(
  state: SimState, rawText: string, source: string | undefined, events: SimEvent[],
): void {
  const text = cleanNarrationText(rawText);
  if (!text) {
    events.push({
      type: "commandRejected", actor: null, commandKind: "narrate",
      reason: "narration is empty, malformed or too long",
    });
    return;
  }
  const from = (source ?? "director").slice(0, 40);
  pushJournal(state, text, from);
  events.push({ type: "narration", text, source: from });
}

const DREAM_MOOD: Record<string, number> = { faint: 3, vivid: 6 };

// Apply one fired beat. Returns the narration line for the feed
// and journal; effect events collect in `effects` so beatFired
// can be announced before them.
function applyBeat(
  state: SimState, beat: ScheduledBeat, effects: SimEvent[],
): string {
  const hero = heroOf(state);
  const day = dayAtStep(state.step);
  switch (beat.kind) {
    case "weatherOmen": {
      const omen = omenText(state.seed, day);
      return beat.narration ? `${omen} ${beat.narration}` : omen;
    }
    case "narration":
      return beat.narration ?? "";
    case "dream": {
      const gain = DREAM_MOOD[beat.params.intensity ?? "faint"] ?? 3;
      let slept = false;
      for (const actor of livingParty(state)) {
        actor.mood = Math.max(0, Math.min(100, actor.mood + gain));
        if (actor.asleep) slept = true;
      }
      return beat.narration ?? (slept
        ? "A kind dream, half remembered by morning."
        : "For a moment the island feels almost gentle.");
    }
    case "shipSighting": {
      state.director.shipSightings += 1;
      state.director.lastShipStep = state.step;
      return beat.narration ?? (beat.params.distance === "near"
        ? "A ship, close enough to see figures on deck -- then the light goes."
        : "Far off, a sail crosses the horizon and does not turn.");
    }
    case "newcomerArrival": {
      const kind = (beat.params.arrival ?? "ashore") as ArrivalKind;
      const arrived = rollArrival(state, kind, effects);
      if (arrived) return beat.narration ?? "Someone new has come to the island.";
      return "The shore stays empty. Whoever the story promised, not today.";
    }
    case "animalMigration": {
      const species = beat.params.species ?? "";
      const count = beat.params.count ?? 1;
      const act = animalAct(species) ?? "hunt";
      const spots = state.entities
        .filter((entity) => entity.kind === "animal" && entity.species === species)
        .sort((a, b) => {
          const leftA = a.stocks[act] ? stockAvailable(a.stocks[act], act, state.step) : 0;
          const leftB = b.stocks[act] ? stockAvailable(b.stocks[act], act, state.step) : 0;
          return leftA - leftB || a.id - b.id;
        })
        .slice(0, count);
      for (const spot of spots) {
        // The engine restocks the local population to its cap and
        // brings a spent spot back at home -- bounded by STOCKS.
        spot.stocks[act] = { left: STOCKS[act]?.cap ?? 0, atStep: state.step };
        if (spot.animalMode === "gone") {
          spot.animalMode = "graze";
          spot.modeSteps = 80;
          spot.x = spot.homeX;
          spot.y = spot.homeY;
        }
      }
      return beat.narration ??
        (spots.length
          ? `Fresh ${species} sign everywhere -- they are moving through.`
          : `No ${species} sign at all. The island keeps its own counsel.`);
    }
    case "resourceWindfall": {
      const item = beat.params.item ?? "berries";
      const count = beat.params.count ?? 1;
      const name = itemDef(item)?.name ?? item;
      if (hero && !hero.dead) {
        // Washed up / turned up beside the hero as a ground item
        // to pick up, not straight into the pack.
        const offsets: [number, number][] = [[1, 0], [0, 1], [-1, 0], [0, -1], [1, 1], [-1, 1]];
        let placed = false;
        for (const [dx, dy] of offsets) {
          const x = Math.floor(hero.x) + dx;
          const y = Math.floor(hero.y) + dy;
          if (!passable(state.world, x, y)) continue;
          const existing = state.entities.find((entity) =>
            entity.kind === "item" && entity.item === item &&
            Math.floor(entity.x) === x && Math.floor(entity.y) === y);
          if (existing) existing.count += count;
          else {
            const entity = makeEntity(
              allocateId(state), "item", x + 0.5, y + 0.5, tileAt(state.world, x, y) ?? "",
            );
            entity.item = item;
            entity.count = count;
            state.entities.push(entity);
          }
          placed = true;
          break;
        }
        if (!placed) addItem(state, hero, item, count, effects);
      }
      return beat.narration ?? `Luck: ${count} ${name.toLowerCase()} within reach.`;
    }
  }
}

// Triggers present in this step's events so far. A death, a
// takeover and a newcomer are big events; a newcomer is also a
// discovery. Ship/discovery can also be raised by command (later
// systems: sites, rescue) and by a ship beat firing below.
function triggersFrom(events: SimEvent[]): Set<BeatTriggerKind> {
  const triggers = new Set<BeatTriggerKind>();
  for (const event of events) {
    if (event.type === "actorDied" || event.type === "tookOver") triggers.add("bigEvent");
    if (event.type === "newcomerArrived") {
      triggers.add("bigEvent");
      triggers.add("discovery");
    }
    if (event.type === "beatFired" && event.kind === "shipSighting") triggers.add("ship");
  }
  return triggers;
}

export function updateDirector(
  state: SimState, events: SimEvent[],
  externalTriggers: readonly BeatTriggerKind[] = [],
): void {
  ensureDirector(state);
  // Fast path: no pending beats is the steady state, and the
  // perf gate measures it -- no allocation, no trigger scan.
  if (!state.director.beats.length) return;
  const triggers = state.director.beats.some((beat) => beat.fireStep === null)
    ? triggersFrom(events) : new Set<BeatTriggerKind>();
  for (const trigger of externalTriggers) triggers.add(trigger);
  // Fire due beats in scheduled order; a firing ship/newcomer can
  // raise a trigger for a later pending beat in the same step.
  // Bounded by the pending count, so chains always terminate.
  let guard = state.director.beats.length + 1;
  while (guard-- > 0) {
    const index = state.director.beats.findIndex((beat) =>
      beat.fireStep !== null ? beat.fireStep <= state.step : triggers.has(beat.trigger.kind));
    if (index < 0) break;
    const [beat] = state.director.beats.splice(index, 1) as [ScheduledBeat];
    const effects: SimEvent[] = [];
    const narration = applyBeat(state, beat, effects).slice(0, MAX_NARRATION_CHARS);
    if (narration) pushJournal(state, narration, beat.source);
    events.push({ type: "beatFired", beatId: beat.id, kind: beat.kind, narration });
    events.push(...effects);
    if (beat.kind === "shipSighting") triggers.add("ship");
    if (effects.some((event) => event.type === "newcomerArrived")) {
      triggers.add("bigEvent");
      triggers.add("discovery");
    }
  }
  // Whatever is left past its expiry falls away with an event.
  for (let i = state.director.beats.length - 1; i >= 0; i--) {
    const beat = state.director.beats[i] as ScheduledBeat;
    if (state.step >= beat.expiresStep) {
      state.director.beats.splice(i, 1);
      events.push({ type: "beatExpired", beatId: beat.id, kind: beat.kind });
    }
  }
}
