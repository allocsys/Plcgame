// Provider-output validation (plan.md 6.8, S5-T1): whatever a
// director returns is unknown data until it passes the beat
// schema in rules/beats.ts. The controller runs this to decide
// whether a batch is usable or the fallback table should cover
// it; the sim then re-validates on the scheduleBeats command and
// emits beatDropped events for the malformed entries, so this
// pass never has to be trusted.

import { cleanNarrationText, validateBeats } from "../rules/beats.ts";
import type { DroppedBeat, ScheduledBeat } from "../rules/beats.ts";
import type { BeatBatch } from "./types.ts";

export interface ParsedBatch {
  narration: string | null;
  // Beats that passed validation, scheduled form.
  beats: ScheduledBeat[];
  dropped: DroppedBeat[];
  // The raw beat entries as sent, for the sim to re-validate
  // (and announce drops) on the command stream.
  rawBeats: unknown[];
  // The optional Discovery lines as sent, still unknown data.
  discoveryLines?: unknown;
}

export function parseBeatBatch(
  raw: unknown, ctx: { step: number; source?: string; newcomerWaiting?: boolean },
): ParsedBatch {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    return {
      narration: null, beats: [], rawBeats: [],
      dropped: [{ index: -1, kind: "", reason: "batch is not an object" }],
    };
  }
  const record = raw as Record<string, unknown>;
  const dropped: DroppedBeat[] = [];
  let narration: string | null = null;
  if (record.narration !== undefined && record.narration !== null) {
    narration = cleanNarrationText(record.narration);
    if (!narration) {
      dropped.push({ index: -1, kind: "", reason: "batch narration is malformed or too long" });
    }
  }
  const rawBeats = Array.isArray(record.beats) ? record.beats : [];
  if (!Array.isArray(record.beats)) {
    dropped.push({ index: -1, kind: "", reason: "batch beats is not a list" });
  }
  const validated = validateBeats(rawBeats, ctx);
  return {
    narration,
    beats: validated.beats,
    dropped: [...dropped, ...validated.dropped],
    rawBeats,
    ...(record.discoveryLines !== undefined ? { discoveryLines: record.discoveryLines } : {}),
  };
}

// A validated beat back to input form (fallback batches and tests
// round-trip through the same command path as provider batches).
export function batchFromBeats(beats: ScheduledBeat[], narration?: string): BeatBatch {
  return {
    beats: beats.map((beat) => ({
      id: beat.id,
      kind: beat.kind,
      trigger: { kind: beat.trigger.kind, step: beat.trigger.step, day: beat.trigger.day },
      params: { ...beat.params },
      ...(beat.narration ? { narration: beat.narration } : {}),
    })),
    ...(narration ? { narration } : {}),
  };
}

// Tolerant JSON extraction from provider text (S5-T3): models
// wrap JSON in code fences or prose despite instructions, so
// strip fences and take the outermost {...} span. Returns the
// parsed value, or null when there is no parseable object --
// the caller turns that into a malformed batch (dropped with an
// event) plus fallback, never a crash.
export function extractJson(text: string): unknown {
  const unfenced = text.replace(/```(?:json)?/gi, " ");
  const start = unfenced.indexOf("{");
  const end = unfenced.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  try {
    return JSON.parse(unfenced.slice(start, end + 1)) as unknown;
  } catch {
    return null;
  }
}
