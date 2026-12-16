// Dialogue reactions (plan.md L2): engine-templated lines a companion says
// about how they are led — grievance, bond and the conduct read, judged by
// their own traits. No LLM call, no rng drawn from the act stream: the line
// is picked by a seeded hash of world seed, clock, actor and band, so the
// same moment always says the same thing and replays stay deterministic.
import { seeded } from "../core/util.js";
import { actorName, heroOf } from "./actor.js";
import { hasTrait, relOf } from "./bond.js";
import { conductLabel, perceivedConduct } from "./conduct.js";

// The HUD conduct read, refined past the bare label: what the party believes
// and what it is doing to them. Label only, never the raw score (L1 rule).
export function conductLine(s) {
  const label = conductLabel(s);
  return {
    selfless: "They read you as selfless — the party would follow you into the surf.",
    fair: "They read you as fair — shares and orders are trusted.",
    rough: "They read you as rough — orders land, but they are watched.",
    selfish: "They read you as selfish — every share is counted twice.",
    tyrannical: "They read you as tyrannical — obedience is fear, not trust."
  }[label] || label;
}

const LINES = {
  // Grievance held, by the trait that judges hardest.
  fairMinded: ["Equal shares, or don't call it a party.", "I count the portions. So does everyone."],
  proud: ["I take orders. I don't take being used.", "Ask me like a person, not a tool."],
  loyal: ["I've followed you this far. Don't make it hard to keep doing it.", "I want to trust the plan. Help me."],
  pragmatic: ["Selfish can work. This isn't working.", "Show me the payoff and I'll stop complaining."],
  wary: ["I knew the shares would slide your way.", "Watching you is becoming a job of its own."],
  grievance: ["We need to talk about how things are shared.", "It isn't the hunger. It's who eats first."],
  hostile: ["Don't ask me for anything. Not today.", "We're done pretending this is fair."],
  theft: ["I count the portions. Mine keeps coming up short.", "Stores are for the party. All of the party."],
  desertion: ["I could walk to the far side and never look back.", "Don't be surprised if my pack is gone one morning."],
  mutiny: ["We follow orders that keep us alive. Not these.", "Ask the others how they read your leadership."],
  // The other end: trust earned.
  devoted: ["Where you go, I go. That's settled.", "You kept us alive. I remember that."],
  content: ["Fair shares, fair orders. I can work with that.", "We're a party. It feels like one."]
};

// One reaction line for a companion, or "" when nothing is pressing enough
// to say. Bands: hostile (bond done), grievance (held, trait-worded),
// devoted/content (trust, only when conduct reads fair or better).
export function reactionLine(s, companion) {
  if (!s || !companion || companion === heroOf(s) || companion.hp <= 0 || companion.fate) return "";
  const rel = relOf(companion), label = conductLabel(s);
  let band = null;
  if (s.crisis?.actorId === companion.id && ["theft", "desertion", "mutiny"].includes(s.crisis.kind))
    band = s.crisis.kind; // L3 warning sign, in their own words
  else if (rel.bond < 20 || rel.grievance >= 55) band = "hostile";
  else if (rel.grievance >= 15 || (rel.bond < 35 && ["selfish", "tyrannical"].includes(label)))
    band = ["fairMinded", "proud", "loyal", "pragmatic", "wary"].find(t => hasTrait(companion, t)) || "grievance";
  else if (rel.bond >= 75 && perceivedConduct(s) >= 50) band = "devoted";
  else if (rel.bond >= 60 && rel.grievance < 5 && perceivedConduct(s) >= 55) band = "content";
  if (!band) return "";
  const list = LINES[band];
  const pick = Math.floor(seeded(((s.wseed || 1) * 2654435761 + (s.time || 0) * 97
    + (companion.id || 0) * 13 + band.length * 7) >>> 0)() * list.length) % list.length;
  return actorName(companion) + ": \"" + list[pick] + "\"";
}
