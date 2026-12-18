// Director controller (plan.md 6.8, S5-T1/T2): the app/director
// layer that decides when to call, enforces the cap, and turns a
// batch into commands. It never blocks: tick() starts a call and
// returns; the sim keeps stepping while a provider thinks, and
// beats enter state only as scheduleBeats/narrate commands when
// the answer lands. A late, failed or malformed answer falls back
// to the built-in table; an answer that arrives on a later day is
// discarded (that day's dawn call covers it).
//
// Cap: one dawn call + one big-event reserve per in-game day, no
// carry-over. The counters live in sim state (claimed through the
// directorCall command, so saves/replays agree); this layer also
// remembers which day it started each slot, so frames with no sim
// step cannot double-call before the claim lands.

import { dayAtStep } from "../rules/time-scale.ts";
import type { Command } from "../sim/commands.ts";
import type { SimEvent } from "../sim/events.ts";
import type { SimState } from "../sim/state.ts";
import { fallbackBatch } from "./fallback.ts";
import { buildSummary } from "./summary.ts";
import type { BeatBatch, Director, DirectorSummary } from "./types.ts";
import { parseBeatBatch } from "./validate.ts";

export const DIRECTOR_TIMEOUT_MS = 20_000;
// Fallback batches for big events after the reserve is spent are
// free, but not endless: at most this many per day.
export const MAX_FALLBACK_EVENT_BATCHES = 2;

export interface CallStatus {
  day: number;
  dawnUsed: boolean;
  eventUsed: boolean;
  total: number;
}

// Read the day-stamped counters: a new day reads as zero, which
// is what makes an unused reserve not carry over.
export function callStatus(state: SimState): CallStatus {
  const day = dayAtStep(state.step);
  const director = state.director;
  const sameDay = director && director.callDay === day;
  const dawn = sameDay ? director.dawnCalls : 0;
  const event = sameDay ? director.eventCalls : 0;
  return { day, dawnUsed: dawn >= 1, eventUsed: event >= 1, total: dawn + event };
}

// What counts as a big event worth the reserve call (plan.md 6.8:
// a death, a first discovery, a ship sighting). Returns the label
// the summary carries, or null.
export function bigEventOf(event: SimEvent): string | null {
  switch (event.type) {
    case "actorDied": return "death";
    case "tookOver": return "takeover";
    case "newcomerArrived": return "newcomer";
    case "beatFired": return event.kind === "shipSighting" ? "ship" : null;
    default: return null;
  }
}

function recentLine(event: SimEvent): string | null {
  switch (event.type) {
    case "note": return event.text;
    case "narration": return event.text;
    case "beatFired": return event.narration || null;
    case "actorDied": return `Someone died (${event.cause}).`;
    case "newcomerArrived": return `${event.name} arrived on the island.`;
    case "companionJoined": return `${event.name} joined the party.`;
    case "companionLeft": return `${event.name} left the party.`;
    case "fireLit": return "A fire was lit.";
    case "fireOut": return "A fire went out.";
    default: return null;
  }
}

// Where the app is visible or not (the platform LifecycleAdapter
// fits). Solo play is paused while hidden, so the call timeout
// must not run then either (#251).
export interface VisibilitySource {
  isVisible(): boolean;
  onChange(listener: (visible: boolean) => void): () => void;
}

// A timeout that only counts visible time: hiding the app stops
// the clock, showing it resumes with what was left. Without a
// visibility source it is a plain timeout. Returns a cancel.
export function visibleTimeout(
  ms: number, onTimeout: () => void, visibility?: VisibilitySource,
): () => void {
  if (!visibility) {
    const plain = setTimeout(onTimeout, ms);
    return () => clearTimeout(plain);
  }
  let remaining = ms;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let startedAt = 0;
  let done = false;
  const run = (): void => {
    startedAt = Date.now();
    timer = setTimeout(() => {
      timer = null;
      done = true;
      onTimeout();
    }, remaining);
  };
  const pause = (): void => {
    if (timer === null) return;
    clearTimeout(timer);
    timer = null;
    remaining = Math.max(0, remaining - (Date.now() - startedAt));
  };
  if (visibility.isVisible()) run();
  const off = visibility.onChange((visible) => {
    if (done) return;
    if (visible) {
      if (timer === null) run();
    } else {
      pause();
    }
  });
  return () => {
    done = true;
    if (timer !== null) clearTimeout(timer);
    timer = null;
    off();
  };
}

export interface DirectorControllerDeps {
  // Null/absent = fallback table only (no key, offline). A
  // getter lets Menu settings swap providers without a restart.
  director?: Director | null | (() => Director | null);
  enqueue(command: Command): void;
  getState(): SimState;
  timeoutMs?: number;
  // Absent = always counts (tests, tools). The app passes the
  // platform lifecycle so a backgrounded call is not timed out.
  visibility?: VisibilitySource;
}

export interface DirectorController {
  // Call once per frame (or step batch) with the events that
  // landed. Starts the dawn call when a new day has not had one,
  // and the reserve call / fallback batch on a big event.
  tick(events?: readonly SimEvent[]): void;
  readonly pending: boolean;
  // Free-form say (S5-T3 minimal): the line is journaled at
  // once; with an AI director its narration lands as a beat
  // when it arrives, without one the echo is the whole story.
  // Never blocks, never spends a dawn/event call slot (the cap
  // is on scheduled director calls; say is the player's own
  // action), one in flight at a time.
  say(text: string): void;
}

export function createDirectorController(deps: DirectorControllerDeps): DirectorController {
  const timeoutMs = (): number => deps.timeoutMs ?? DIRECTOR_TIMEOUT_MS;
  let token = 0;
  let inFlight: { slot: "dawn" | "event"; day: number; token: number } | null = null;
  let dawnStartedDay = 0;
  let eventStartedDay = 0;
  let fallbackEventDay = 0;
  let fallbackEventCount = 0;
  const recent: string[] = [];
  // A big event that landed while a call was in flight, waiting
  // for the reserve call.
  let queued: { label: string; day: number } | null = null;

  function handleBigEvent(bigEvent: string): void {
    const status = callStatus(deps.getState());
    const reserveFree = !status.eventUsed && eventStartedDay !== status.day;
    if (reserveFree && !inFlight) {
      startCall("event", bigEvent);
    } else if (reserveFree && !queued) {
      queued = { label: bigEvent, day: status.day };
    } else {
      // Reserve spent, running or already spoken for: fallback
      // table (plan.md 6.8).
      fallbackEvent(bigEvent);
    }
  }

  function enqueueBatch(batch: BeatBatch, source: string): void {
    if (batch.narration) deps.enqueue({ kind: "narrate", text: batch.narration, source });
    if (batch.beats.length) {
      deps.enqueue({ kind: "scheduleBeats", beats: batch.beats, source });
    }
  }

  function settle(
    flight: { slot: "dawn" | "event"; day: number; token: number },
    summary: DirectorSummary, raw: unknown, source: string,
  ): void {
    if (inFlight?.token !== flight.token) return; // superseded/timed out
    inFlight = null;
    deps.enqueue({ kind: "directorSettle", slot: flight.slot });
    const state = deps.getState();
    if (dayAtStep(state.step) !== flight.day) return; // late: new day covers it
    const parsed = parseBeatBatch(raw, {
      step: state.step, source, newcomerWaiting: state.newcomer !== null,
    });
    // Discovery lines ride in the same answer (no extra call); the
    // sim cleans them and falls back to its templates for any missing.
    if (parsed.discoveryLines !== undefined) {
      deps.enqueue({ kind: "discoveryLines", lines: parsed.discoveryLines });
    }
    if (parsed.beats.length || parsed.narration) {
      // Raw beats go on the command stream: the sim re-validates
      // and announces drops; narration lands in the journal.
      if (parsed.narration) {
        deps.enqueue({ kind: "narrate", text: parsed.narration, source });
      }
      if (parsed.rawBeats.length) {
        deps.enqueue({
          kind: "scheduleBeats",
          beats: parsed.rawBeats as BeatBatch["beats"], source,
        });
      }
      return;
    }
    // Empty/malformed answer: the fallback table covers the call.
    // Malformed entries still go through the sim so each drop is
    // announced as a beatDropped event; a wholly malformed batch
    // (beats not a list) drops the same way. A failed/timed-out
    // call settles as null and stays silent -- no drop event.
    if (raw !== null && raw !== undefined) {
      const beats = parsed.rawBeats.length
        ? parsed.rawBeats
        : (raw as { beats?: unknown }).beats;
      deps.enqueue({
        kind: "scheduleBeats",
        beats: beats as BeatBatch["beats"], source,
      });
    }
    enqueueBatch(fallbackBatch(summary), "fallback");
  }

  function startCall(slot: "dawn" | "event", bigEvent?: string): void {
    const state = deps.getState();
    const summary = buildSummary(state, {
      reason: slot === "dawn" ? "dawn" : "bigEvent",
      bigEvent, recentEvents: recent,
    });
    // Claim the slot in sim state first, so the cap survives a
    // save/reload even if the answer never arrives.
    deps.enqueue({ kind: "directorCall", slot });
    token += 1;
    const flight = { slot, day: summary.day, token };
    inFlight = flight;
    if (slot === "dawn") dawnStartedDay = summary.day;
    else eventStartedDay = summary.day;
    const director = typeof deps.director === "function"
      ? deps.director() : deps.director ?? null;
    if (!director) {
      // Fallback only: still async-shaped, still capped, and the
      // batch lands as commands on the next step.
      void Promise.resolve().then(() => settle(flight, summary, fallbackBatch(summary), "fallback"));
      return;
    }
    let cancelTimeout = (): void => undefined;
    const timedOut = new Promise<never>((_resolve, reject) => {
      cancelTimeout = visibleTimeout(
        timeoutMs(), () => reject(new Error("director timed out")), deps.visibility,
      );
    });
    void Promise.race([director.plan(summary), timedOut])
      .then((batch) => settle(flight, summary, batch, director.name))
      .catch(() => settle(flight, summary, null, director.name))
      .finally(cancelTimeout);
  }

  function fallbackEvent(bigEvent: string): void {
    const state = deps.getState();
    const day = dayAtStep(state.step);
    if (fallbackEventDay !== day) {
      fallbackEventDay = day;
      fallbackEventCount = 0;
    }
    if (fallbackEventCount >= MAX_FALLBACK_EVENT_BATCHES) return;
    fallbackEventCount += 1;
    const summary = buildSummary(state, {
      reason: "bigEvent", bigEvent, recentEvents: recent,
    });
    enqueueBatch(fallbackBatch(summary), "fallback");
  }

  // A slot claimed today that this controller never started was
  // in flight when the page reloaded: its answer is gone, so the
  // fallback table covers it (no second provider call).
  function recoverLostCalls(): void {
    const state = deps.getState();
    const day = dayAtStep(state.step);
    const director = state.director;
    if (!director || director.callDay !== day) return;
    for (const slot of ["dawn", "event"] as const) {
      const open = slot === "dawn" ? director.dawnOpen : director.eventOpen;
      const startedDay = slot === "dawn" ? dawnStartedDay : eventStartedDay;
      if (!open || startedDay === day) continue;
      if (slot === "dawn") dawnStartedDay = day;
      else eventStartedDay = day;
      const summary = buildSummary(state, {
        reason: slot === "dawn" ? "dawn" : "bigEvent", recentEvents: recent,
      });
      enqueueBatch(fallbackBatch(summary), "fallback");
      deps.enqueue({ kind: "directorSettle", slot });
    }
  }

  let sayInFlight = false;
  function say(text: string): void {
    const line = text.replace(/\s+/g, " ").trim().slice(0, 200);
    if (!line) return;
    // The echo/decisions record lands immediately, AI or not.
    deps.enqueue({ kind: "narrate", text: `You: ${line}`, source: "say" });
    const director = typeof deps.director === "function"
      ? deps.director() : deps.director ?? null;
    if (!director?.say || sayInFlight) return;
    sayInFlight = true;
    const state = deps.getState();
    const summary = buildSummary(state, { reason: "bigEvent", recentEvents: recent });
    let cancelTimeout = (): void => undefined;
    const timedOut = new Promise<never>((_resolve, reject) => {
      cancelTimeout = visibleTimeout(
        timeoutMs(), () => reject(new Error("say timed out")), deps.visibility,
      );
    });
    void Promise.race([director.say(line, summary), timedOut])
      .then((narration) => {
        if (narration) {
          deps.enqueue({
            kind: "scheduleBeats", source: director.name,
            beats: [{ kind: "narration", trigger: { kind: "now" }, narration }],
          });
        }
      })
      .catch(() => undefined) // the echo stands; no error spam
      .finally(() => {
        sayInFlight = false;
        cancelTimeout();
      });
  }

  return {
    say,
    get pending() {
      return inFlight !== null;
    },
    tick(events: readonly SimEvent[] = []): void {
      let bigEvent: string | null = null;
      for (const event of events) {
        const line = recentLine(event);
        if (line) {
          recent.push(line);
          if (recent.length > 8) recent.shift();
        }
        bigEvent ??= bigEventOf(event);
      }
      recoverLostCalls();
      if (queued && !inFlight) {
        const { label, day } = queued;
        queued = null;
        // Its day ended while it waited: no call, but still a beat.
        if (day === callStatus(deps.getState()).day) handleBigEvent(label);
        else fallbackEvent(label);
      }
      if (bigEvent) handleBigEvent(bigEvent);
      const status = callStatus(deps.getState());
      if (!inFlight && !status.dawnUsed && dawnStartedDay !== status.day) {
        startCall("dawn");
      }
    },
  };
}
