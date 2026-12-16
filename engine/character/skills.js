// Skills and lessons: levels from xp, knowing a topic, learning from mistakes,
// and training by doing an act.
import Ch from "./character.js";
import Cd from "./conditions.js";
import { mods } from "./health.js";
import Mood from "./mood.js";
import { TRAINS } from "../run/acts.js";

export const skill = (s, k) => Ch.levelOf(s.xp?.[k]);

export const knows = (s, topic) => Ch.knows(s.char, s.xp, s.lessons, topic);

// Knowing is not remembering: a clouded mind skips the careful habits. Typed orders are still carried out.
export const recalls = (s, topic) => knows(s, topic) && !Cd.foggy(s);

// Who makes a proper camp (a shelter with a bed of leaves in it, and a fire) without being told: someone who knows to keep off the bare ground,
// or a clever hand with some building behind him. It is who he is, not how he feels: tiredness and hunger make the work slower and rougher
// through the usual odds, they do not decide whether he does it.
export const builder = s => knows(s, "bed") || (Ch.levelOf(s.xp?.building) >= 2 && (s.char?.int ?? 3) >= 4);

// A mistake teaches. Returns the note to show when it has just sunk in (null while still unsure or already known).
export function learn(s, topic) {
  if (knows(s, topic)) return null;
  s.lessons = { ...Ch.cleanLessons(s.lessons), [topic]: (s.lessons?.[topic] || 0) + 1 };
  return knows(s, topic) ? "Lesson learned: " + Ch.TOPICS[topic].replace(/^(\w+)s /, (_, v) => v + " ").toLowerCase() + "." : null;
}

export function train(s, act, ok) {
  const notes = [];
  for (const k of TRAINS[act] || []) {
    const before = skill(s, k);
    s.xp = { ...s.xp, [k]: Math.min(Ch.xpFor(Ch.MAX_LEVEL), (s.xp?.[k] || 0) + Math.round((ok ? 6 : 3) * mods(s).learn * Cd.effects(s).learn * Mood.modifiers(s).xp * 10) / 10) };
    if (skill(s, k) > before) notes.push("Your " + k + " is now level " + skill(s, k) + ".", ...Mood.grant(s, "inspired")); // mastering something inspires, like a discovery
  }
  return notes;
}
