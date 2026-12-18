// Who a feed line is about. The feed stays a list of strings; a line
// about someone carries a small tag in front of its text, written here
// and read by the toast (and stripped for the journal). A companion's
// line gets their name and their party-strip colour, and its leading
// "You ..." is put in the third person ("You find nothing." becomes
// "finds nothing" after the name chip). The hero's line keeps "You"
// and gets only a pale marker.

import type { SimEvent } from "../sim/events.ts";
import type { SimState } from "../sim/state.ts";
import { actorColour } from "./party-model.ts";

const OPEN = "\u0001";
const SEP = "\u0002";
const HERO_COLOUR = "#e8d9b5";
// Events that already name their own subject.
const OWN_SUBJECT = new Set(["actorDied", "tookOver", "companionJoined", "companionLeft"]);

export interface FeedTag { colour: string; name: string; text: string }

// Verbs that are already past tense (or not worth changing).
const PAST = new Set([
  "found", "came", "took", "got", "made", "caught", "lost", "felt", "saw", "ate",
  "drank", "slept", "woke", "said", "heard", "knew", "ran", "fell", "built", "lit",
  "threw", "swam", "dug", "kept", "left", "brought", "wore", "began", "rose",
]);
const KEEP = new Set([
  "can", "could", "will", "won't", "can't", "cannot", "must", "should", "would",
  "were", "had", "didn't", "don't", "may", "might",
]);

function thirdPersonVerb(verb: string): string {
  if (/[^aeiou]y$/.test(verb)) return `${verb.slice(0, -1)}ies`;
  if (/(s|sh|ch|x|z|o)$/.test(verb)) return `${verb}es`;
  return `${verb}s`;
}

// "You find nothing." -> "find nothing" in the third person; the name
// is shown beside it, so the result starts with the verb.
export function thirdPerson(text: string): string {
  if (text.startsWith("You're ")) return `is ${text.slice(7)}`;
  if (text.startsWith("You are ")) return `is ${text.slice(8)}`;
  if (text.startsWith("You have ")) return `has ${text.slice(9)}`;
  const m = /^You (\S+)(.*)$/s.exec(text);
  if (!m) return text;
  const verb = m[1] as string;
  const rest = m[2] as string;
  if (KEEP.has(verb) || PAST.has(verb) || verb.endsWith("ed")) return `${verb}${rest}`;
  return `${thirdPersonVerb(verb)}${rest}`;
}

// The line, tagged with whoever it is about. Lines about nobody in
// particular, or about an event that names its subject, are unchanged.
export function tagFeed(event: SimEvent, line: string | null, state?: SimState): string | null {
  if (!line || !state || OWN_SUBJECT.has(event.type)) return line;
  const id = (event as { actor?: unknown }).actor;
  if (typeof id !== "number") return line;
  const who = state.actors.find((a) => a.id === id);
  if (!who) return line;
  if (who === state.actors[0]) return `${OPEN}${HERO_COLOUR}${SEP}${SEP}${line}`;
  return `${OPEN}${actorColour(who)}${SEP}${who.name}${SEP}${thirdPerson(line)}`;
}

export function parseFeedTag(line: string): FeedTag | null {
  if (!line.startsWith(OPEN)) return null;
  const parts = line.slice(1).split(SEP);
  if (parts.length < 3) return null;
  return { colour: parts[0] as string, name: parts[1] as string, text: parts.slice(2).join(SEP) };
}

export const stripFeedTag = (line: string): string => parseFeedTag(line)?.text ?? line;
