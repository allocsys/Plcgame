// The castaway's body: trait modifiers, injury/illness severity levels, falling ill,
// weakness from empty needs, and the vitals snapshot stamped on events.
import Ch from "./character.js";
import Cd from "./conditions.js";
import { LOW, MAX_LEVEL } from "../core/needs.js";
import { clamp, isInt } from "../core/util.js";

export const mods = s => Ch.mods(s.char);

export const level = n => clamp(isInt(n) ? n : 0, 0, MAX_LEVEL);

// Fall (or sink) ill from a named cause: the one door illness comes through, so the record in
// s.sick (since, cause, care, last change) is always kept. Returns true when the level rose.
export function sicken(s, cause) {
  const cur = Cd.cleanSick(s.sick, s.time, s.illness);
  if (s.illness >= MAX_LEVEL) { s.sick = cur; return false; }
  s.illness = level(s.illness + 1);
  s.sick = { ...cur, since: cur.since ?? s.time, cause: Cd.CAUSES.includes(cause) ? cause : "unknown", changed: s.time };
  return true;
}

export const weak = s => (s.energy < LOW) + (s.hunger < LOW) + (s.thirst < LOW);

export const vitals = s => ({ hp: s.hp, hunger: s.hunger, thirst: s.thirst, warmth: s.warmth, energy: s.energy });
