// Director prompt builders (plan.md 6.8, S5-T4): system + capped
// summary in, one JSON BeatBatch out. The prompt states the beat
// schema the engine will validate against (rules/beats.ts) and
// the standing rule from the old prompt builders: the engine owns
// the clock, every number and every outcome; the director only
// asks for story beats and words the narration. Prompt size is
// capped however bloated the inputs -- memory and recent events
// shrink first, the schema never does.

import {
  BEAT_KINDS, BEAT_TRIGGER_KINDS, MAX_BEATS_PER_BATCH, MAX_NARRATION_CHARS,
  MIGRATION_MAX, WINDFALL_MAX,
} from "../rules/beats.ts";
import { ANIMAL_KINDS } from "../rules/animals.ts";
import { ARRIVALS } from "../rules/companions.ts";
import { LINE_MAX_CHARS } from "../rules/discovery.ts";
import type { DirectorSummary } from "./types.ts";

export const PROMPT_MAX_CHARS = 4200;
export const SAY_MAX_CHARS = 200;

export interface DirectorPrompt {
  system: string;
  user: string;
}

const SYSTEM = [
  "You are the story director of a castaway survival game. The game ENGINE",
  "owns the map, the clock, every number and every outcome. You never set",
  "numbers, grant items directly, move anyone, or decide what happens --",
  "you propose a small batch of story beats and the engine validates each",
  "one and decides what actually occurs when it fires. Unknown kinds,",
  "items or species, impossible triggers and out-of-range counts are",
  "dropped silently, so stay inside the schema.",
  "",
  "Reply with ONLY JSON, no prose and no code fences:",
  '{"narration":"one short line for the journal, or omit",',
  ' "beats":[{"kind":"...","trigger":{"kind":"now"},"params":{},"narration":"optional line shown when the beat fires"}]}',
  "",
  `At most ${MAX_BEATS_PER_BATCH} beats. Narration lines at most ${MAX_NARRATION_CHARS} characters,`,
  "plain sentences, no numbers about outcomes, never promise rescue.",
  `Beat kinds: ${BEAT_KINDS.join(", ")}.`,
  `Trigger kinds: ${BEAT_TRIGGER_KINDS.join(", ")}` +
    ' ("atStep" takes an integer "step"; "dawn"/"dusk" take a "day" of today or tomorrow;',
  ' event triggers take neither).',
  "Params by kind:",
  `- weatherOmen, narration: no params (narration beat needs its narration text).`,
  `- animalMigration: {"species": one of ${ANIMAL_KINDS.join("/")}, "count": 1..${MIGRATION_MAX}}.`,
  `- newcomerArrival: {"arrival": one of ${Object.keys(ARRIVALS).join("/")}}; only if the party is under 3.`,
  '- dream: {"intensity": "faint"|"vivid"}.',
  '- shipSighting: {"distance": "far"|"near"}.',
  `- resourceWindfall: {"item": one of ${Object.keys(WINDFALL_MAX).join("/")}, "count": small}.`,
  "",
  "Favour mood over gifts: omens, dreams, migrations and narration most",
  "days; a windfall only when stores are low; a newcomer or ship rarely.",
].join("\n");

// Added only while STATE says discoveryNear: the same call also words
// the Discovery branch, so no extra LLM call is spent on it.
const DISCOVERY_RULE = [
  "",
  'STATE has "discoveryNear":true: the castaway may soon notice a voice in his head. Also add',
  '"discoveryLines":{"open":"..","silence":"..","win":{"seduce":"..","scare":"..","soften":"..","forget":".."},"lose":{same four keys}}',
  "-- short things HE says, first person, in his own voice and mood.",
  "open: when he notices the voice. silence: when no answer comes. win/lose: his reaction",
  "when that approach to the voice works or fails.",
  `Each at most ${LINE_MAX_CHARS} characters, no numbers, no outcomes beyond his reaction.`,
].join("\n");

function systemFor(summary: DirectorSummary): string {
  return summary.discoveryNear ? SYSTEM + DISCOVERY_RULE : SYSTEM;
}

function userText(summary: DirectorSummary, memoryCap: number): string {
  const { memory, recentEvents, ...rest } = summary;
  const lines = [
    summary.reason === "dawn"
      ? `Dawn of day ${summary.day}. Plan today's beats (dusk included).`
      : `A big event just happened (${summary.bigEvent ?? "event"}). Plan the response beats.`,
    `STATE ${JSON.stringify(rest)}`,
  ];
  if (memory) lines.push(`STORY SO FAR ${memory.slice(0, memoryCap)}`);
  if (recentEvents.length) lines.push(`RECENT ${recentEvents.join(" | ")}`);
  return lines.join("\n");
}

// Build the dawn/big-event prompt, shrinking memory (then recent
// events, via the summary's own cap) until the whole prompt fits.
export function buildDirectorPrompt(summary: DirectorSummary): DirectorPrompt {
  const system = systemFor(summary);
  let memoryCap = summary.memory?.length ?? 0;
  let user = userText(summary, memoryCap);
  while (system.length + user.length > PROMPT_MAX_CHARS && memoryCap > 0) {
    memoryCap = Math.max(0, memoryCap - 120);
    user = userText(summary, memoryCap);
  }
  if (system.length + user.length > PROMPT_MAX_CHARS) {
    user = user.slice(0, Math.max(0, PROMPT_MAX_CHARS - system.length));
  }
  return { system, user };
}

const SAY_SYSTEM = [
  "You narrate a castaway survival game. The ENGINE owns every number and",
  "outcome; you only word the moment. The castaway just spoke or wished",
  "aloud. Reply with ONLY JSON:",
  '{"narration":"1-2 short sentences of mood and response, no outcomes, no numbers, never promise rescue"}',
  `Narration at most ${MAX_NARRATION_CHARS} characters.`,
].join("\n");

// The free-form say prompt: the player's line (capped) plus the
// same capped summary/memory the dawn call gets.
export function buildSayPrompt(summary: DirectorSummary, text: string): DirectorPrompt {
  const said = text.replace(/\s+/g, " ").trim().slice(0, SAY_MAX_CHARS);
  const base = buildDirectorPrompt(summary);
  const user = `${base.user}\nTHE CASTAWAY SAYS: ${said}`;
  return {
    system: SAY_SYSTEM,
    user: user.slice(0, Math.max(0, PROMPT_MAX_CHARS - SAY_SYSTEM.length)),
  };
}
