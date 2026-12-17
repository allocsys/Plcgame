// Story beats (plan.md 6.8, S5-T1): the structured requests a
// director may make, as pure data plus schema validation. This
// lives in rules/ because the sim must store, re-validate and fire
// beats without importing the (async, provider-facing) director/
// layer; director/ wraps this for unknown provider output.
//
// A beat never sets numbers or outcomes. It asks -- a weather omen,
// an animal migration, a newcomer, a dream, a ship, a windfall --
// and the engine validates the ask against these bounds and decides
// what actually happens when it fires (sim/beats.ts). Unknown
// kinds/items/species, impossible triggers and out-of-range numbers
// are dropped with a reason, never a crash.

import { ANIMAL_KINDS } from "./animals.ts";
import { ARRIVALS } from "./companions.ts";
import { itemDef } from "./items.ts";
import { STEPS_PER_DAY, STEPS_PER_OLD_TICK, dayAtStep } from "./time-scale.ts";
import { SEASONS, WEATHER, seasonOfDay, weatherOfDay } from "./weather.ts";

export const BEAT_KINDS = [
  "weatherOmen", "animalMigration", "newcomerArrival", "dream",
  "shipSighting", "resourceWindfall", "narration",
] as const;
export type BeatKind = (typeof BEAT_KINDS)[number];

export const BEAT_TRIGGER_KINDS = [
  "now", "atStep", "dawn", "dusk", "bigEvent", "discovery", "ship",
] as const;
export type BeatTriggerKind = (typeof BEAT_TRIGGER_KINDS)[number];

// Triggers that wait for something to happen instead of a clock time.
export const EVENT_TRIGGERS: readonly BeatTriggerKind[] = ["bigEvent", "discovery", "ship"];

export const MAX_BEATS_PER_BATCH = 6;
export const MAX_PENDING_BEATS = 24;
export const MAX_NARRATION_CHARS = 280;
export const JOURNAL_CAP = 60;
// A beat may be scheduled at most this far ahead, and an event beat
// that has not fired by then expires: beats cover a day, not a week.
export const BEAT_HORIZON_STEPS = 2 * STEPS_PER_DAY;

// What a windfall may wash up / turn up, and the most of it at once.
// Gathered things only: the director cannot hand out crafted gear.
export const WINDFALL_MAX: Readonly<Record<string, number>> = {
  wood: 6, stones: 6, berries: 6, leaves: 6, herbs: 4, feathers: 4,
  bamboo: 4, eggs: 4, fish: 3, crab: 3, salt: 2, hides: 2,
};
export const MIGRATION_MAX = 3;

export interface BeatTrigger {
  kind: BeatTriggerKind;
  step: number | null;
  day: number | null;
}

export interface BeatParams {
  item?: string;
  count?: number;
  species?: string;
  arrival?: string;
  intensity?: string;
  distance?: string;
}

// What a director sends. Fields are validated at runtime, so the
// kind/params are plain strings here, not the narrowed unions.
export interface BeatInput {
  id?: string;
  kind: string;
  trigger: { kind: string; step?: number | null; day?: number | null };
  params?: BeatParams;
  narration?: string;
}

// A validated beat stored in sim state: plain data, hashed, saved.
export interface ScheduledBeat {
  id: string;
  kind: BeatKind;
  trigger: BeatTrigger;
  // Clock step it fires at, or null while it waits for an event.
  fireStep: number | null;
  expiresStep: number;
  params: BeatParams;
  narration: string | null;
  source: string;
  scheduledStep: number;
}

export interface JournalEntry {
  step: number;
  day: number;
  text: string;
  source: string;
}

// Director bookkeeping inside sim state: pending beats, the
// narration journal, and the per-day call counters (plan.md 6.8:
// one dawn call, one big-event reserve, no carry-over -- the
// counters are stamped with their day and read as zero on a new
// day, so an unused reserve never stacks).
export interface DirectorState {
  beats: ScheduledBeat[];
  journal: JournalEntry[];
  callDay: number;
  dawnCalls: number;
  eventCalls: number;
  // Claimed today but no answer or fallback has landed yet; after
  // a reload the controller covers these with the fallback table.
  dawnOpen: boolean;
  eventOpen: boolean;
  nextBeat: number;
  shipSightings: number;
  lastShipStep: number;
}

export function startDirector(): DirectorState {
  return {
    beats: [], journal: [], callDay: 0, dawnCalls: 0, eventCalls: 0,
    dawnOpen: false, eventOpen: false,
    nextBeat: 1, shipSightings: 0, lastShipStep: -1,
  };
}

export function dawnStep(day: number): number {
  return (Math.max(1, Math.floor(day)) - 1) * STEPS_PER_DAY;
}

// Dusk fires as the light starts to go (the season's dusk ramp).
export function duskStep(day: number): number {
  const d = Math.max(1, Math.floor(day));
  return dawnStep(d) + Math.round(SEASONS[seasonOfDay(d)].dusk[0] * STEPS_PER_OLD_TICK);
}

// The omen text is the engine's: the sign of tomorrow's real
// weather (derived from seed + day), whatever the director hoped.
export function omenText(seed: number, day: number): string {
  const tomorrow = weatherOfDay(seed, day + 1);
  return `Signs for tomorrow: ${WEATHER[tomorrow].sign.toLowerCase()}.`;
}

export interface DroppedBeat {
  index: number;
  kind: string;
  reason: string;
}

export interface BeatValidation {
  beats: ScheduledBeat[];
  dropped: DroppedBeat[];
}

export interface ValidateContext {
  step: number;
  source?: string;
  newcomerWaiting?: boolean;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function cleanNarration(value: unknown): string | null | "bad" {
  if (value === undefined || value === null) return null;
  if (typeof value !== "string") return "bad";
  const text = value.replace(/\s+/g, " ").trim();
  if (!text) return null;
  if (text.length > MAX_NARRATION_CHARS) return "bad";
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f\u007f]/.test(value)) return "bad";
  return text;
}

export function cleanNarrationText(value: unknown): string | null {
  const cleaned = cleanNarration(value);
  return cleaned === "bad" ? null : cleaned;
}

const PARAM_KEYS = ["item", "count", "species", "arrival", "intensity", "distance"];

function validateParams(
  kind: BeatKind, raw: unknown, ctx: ValidateContext,
): { params: BeatParams } | { reason: string } {
  if (raw !== undefined && !isRecord(raw)) return { reason: "params is not an object" };
  const given = isRecord(raw) ? raw : {};
  for (const key of Object.keys(given)) {
    if (!PARAM_KEYS.includes(key)) return { reason: `unknown param ${key}` };
  }
  const count = (max: number): number | null => {
    if (given.count === undefined) return 1;
    return Number.isInteger(given.count) && (given.count as number) >= 1 &&
      (given.count as number) <= max ? (given.count as number) : null;
  };
  switch (kind) {
    case "weatherOmen":
    case "narration":
      return Object.keys(given).length
        ? { reason: `${kind} takes no params` } : { params: {} };
    case "dream": {
      const intensity = given.intensity ?? "faint";
      if (intensity !== "faint" && intensity !== "vivid") {
        return { reason: `unknown dream intensity ${String(intensity)}` };
      }
      return { params: { intensity } };
    }
    case "shipSighting": {
      const distance = given.distance ?? "far";
      if (distance !== "far" && distance !== "near") {
        return { reason: `unknown ship distance ${String(distance)}` };
      }
      return { params: { distance } };
    }
    case "newcomerArrival": {
      const arrival = given.arrival ?? "ashore";
      if (typeof arrival !== "string" || !Object.hasOwn(ARRIVALS, arrival)) {
        return { reason: `unknown arrival kind ${String(arrival)}` };
      }
      if (ctx.newcomerWaiting) return { reason: "a newcomer is already waiting" };
      return { params: { arrival } };
    }
    case "animalMigration": {
      const species = given.species;
      if (typeof species !== "string" || !(ANIMAL_KINDS as readonly string[]).includes(species)) {
        return { reason: `unknown species ${String(species)}` };
      }
      const n = count(MIGRATION_MAX);
      if (n === null) return { reason: `migration count out of range 1..${MIGRATION_MAX}` };
      return { params: { species, count: n } };
    }
    case "resourceWindfall": {
      const item = given.item;
      if (typeof item !== "string" || !itemDef(item)) {
        return { reason: `unknown item ${String(item)}` };
      }
      const max = WINDFALL_MAX[item];
      if (max === undefined) return { reason: `${item} cannot arrive as a windfall` };
      const n = count(max);
      if (n === null) return { reason: `windfall count out of range 1..${max} for ${item}` };
      return { params: { item, count: n } };
    }
  }
}

function validateTrigger(
  raw: unknown, ctx: ValidateContext,
): { trigger: BeatTrigger; fireStep: number | null } | { reason: string } {
  if (!isRecord(raw) || typeof raw.kind !== "string") {
    return { reason: "trigger is missing" };
  }
  const kind = raw.kind as BeatTriggerKind;
  if (!(BEAT_TRIGGER_KINDS as readonly string[]).includes(kind)) {
    return { reason: `unknown trigger ${raw.kind}` };
  }
  const today = dayAtStep(ctx.step);
  if (kind === "now") {
    return { trigger: { kind, step: null, day: null }, fireStep: ctx.step };
  }
  if (kind === "atStep") {
    const step = raw.step;
    if (!Number.isInteger(step)) return { reason: "atStep trigger needs an integer step" };
    const at = step as number;
    if (at < ctx.step) return { reason: `atStep ${at} is already past` };
    if (at > ctx.step + BEAT_HORIZON_STEPS) return { reason: "atStep is beyond the beat horizon" };
    return { trigger: { kind, step: at, day: null }, fireStep: at };
  }
  if (kind === "dawn" || kind === "dusk") {
    const day = raw.day ?? today;
    if (!Number.isInteger(day)) return { reason: `${kind} trigger needs an integer day` };
    const d = day as number;
    if (d < today || d > today + 1) return { reason: `${kind} day ${d} is not today or tomorrow` };
    const fireStep = kind === "dawn" ? dawnStep(d) : duskStep(d);
    if (fireStep < ctx.step) return { reason: `${kind} on day ${d} is already past` };
    return { trigger: { kind, step: null, day: d }, fireStep };
  }
  // Event triggers wait; a step/day on them is a malformed ask.
  if ((raw.step !== undefined && raw.step !== null) ||
      (raw.day !== undefined && raw.day !== null)) {
    return { reason: `${kind} trigger takes no step or day` };
  }
  return { trigger: { kind, step: null, day: null }, fireStep: null };
}

// Validate a batch of unknown beats. Good beats come back scheduled
// (plain data, ready for state); bad ones are dropped with reasons.
// At most MAX_BEATS_PER_BATCH survive a single batch.
export function validateBeats(raw: unknown, ctx: ValidateContext): BeatValidation {
  const beats: ScheduledBeat[] = [];
  const dropped: DroppedBeat[] = [];
  if (!Array.isArray(raw)) {
    return { beats, dropped: [{ index: -1, kind: "", reason: "beats is not a list" }] };
  }
  const source = (ctx.source ?? "director").slice(0, 40);
  raw.forEach((entry, index) => {
    const kindLabel = isRecord(entry) && typeof entry.kind === "string" ? entry.kind : "";
    const drop = (reason: string): void => {
      dropped.push({ index, kind: kindLabel, reason });
    };
    if (beats.length >= MAX_BEATS_PER_BATCH) return drop("batch is over the beat cap");
    if (!isRecord(entry)) return drop("beat is not an object");
    if (!(BEAT_KINDS as readonly string[]).includes(kindLabel)) {
      return drop(`unknown beat kind ${kindLabel || "(missing)"}`);
    }
    const kind = kindLabel as BeatKind;
    let id = `b${ctx.step}-${index}`;
    if (entry.id !== undefined && entry.id !== null) {
      if (typeof entry.id !== "string" || !/^[A-Za-z0-9_-]{1,40}$/.test(entry.id)) {
        return drop("beat id is malformed");
      }
      id = entry.id;
    }
    if (beats.some((beat) => beat.id === id)) return drop(`duplicate beat id ${id}`);
    const trigger = validateTrigger(entry.trigger, ctx);
    if ("reason" in trigger) return drop(trigger.reason);
    const params = validateParams(kind, entry.params, ctx);
    if ("reason" in params) return drop(params.reason);
    const narration = cleanNarration(entry.narration);
    if (narration === "bad") {
      return drop(`narration is malformed or over ${MAX_NARRATION_CHARS} chars`);
    }
    if (kind === "narration" && !narration) return drop("narration beat needs narration text");
    beats.push({
      id, kind, trigger: trigger.trigger, fireStep: trigger.fireStep,
      expiresStep: trigger.fireStep === null
        ? ctx.step + STEPS_PER_DAY
        : trigger.fireStep + STEPS_PER_OLD_TICK,
      params: params.params, narration, source, scheduledStep: ctx.step,
    });
  });
  return { beats, dropped };
}

// Sanitize director state from a save: re-validate pending beats
// against the loaded step (past/expired ones fall away), cap the
// journal, clamp the counters. Anything malformed starts fresh.
export function cleanDirector(value: unknown, step: number): DirectorState {
  const fresh = startDirector();
  if (!isRecord(value)) return fresh;
  const rawBeats = Array.isArray(value.beats) ? value.beats : [];
  const kept: ScheduledBeat[] = [];
  for (const entry of rawBeats.slice(0, MAX_PENDING_BEATS)) {
    const { beats } = validateBeats([entry], { step, source: "save" });
    const beat = beats[0];
    if (!beat || kept.some((b) => b.id === beat.id)) continue;
    // Keep the original expiry/source/scheduled step when sane.
    if (isRecord(entry)) {
      if (Number.isInteger(entry.expiresStep) && (entry.expiresStep as number) > step) {
        beat.expiresStep = entry.expiresStep as number;
      }
      if (typeof entry.source === "string") beat.source = entry.source.slice(0, 40);
      if (Number.isInteger(entry.scheduledStep)) {
        beat.scheduledStep = entry.scheduledStep as number;
      }
    }
    if (beat.expiresStep > step) kept.push(beat);
  }
  fresh.beats = kept;
  if (Array.isArray(value.journal)) {
    for (const entry of value.journal.slice(-JOURNAL_CAP)) {
      if (!isRecord(entry)) continue;
      const text = cleanNarrationText(entry.text);
      if (!text || !Number.isInteger(entry.step) || !Number.isInteger(entry.day)) continue;
      fresh.journal.push({
        step: entry.step as number, day: entry.day as number, text,
        source: typeof entry.source === "string" ? entry.source.slice(0, 40) : "director",
      });
    }
  }
  const int = (v: unknown, max: number): number =>
    Number.isInteger(v) ? Math.max(0, Math.min(max, v as number)) : 0;
  fresh.callDay = int(value.callDay, 100000);
  fresh.dawnCalls = int(value.dawnCalls, 2);
  fresh.eventCalls = int(value.eventCalls, 2);
  fresh.dawnOpen = value.dawnOpen === true;
  fresh.eventOpen = value.eventOpen === true;
  fresh.nextBeat = Math.max(1, int(value.nextBeat, 1000000));
  fresh.shipSightings = int(value.shipSightings, 100000);
  fresh.lastShipStep = Number.isInteger(value.lastShipStep)
    ? (value.lastShipStep as number) : -1;
  return fresh;
}
