// Showing the result (plan.md R4.2): engine events as log lines, a playback timeline, the outcome
// line for the AI's history, local (no-AI) plans and the end text.
import Sv from "../index.js";
import Steps from "../planning/steps.js";
import { str } from "../save/format.js";
import { endingFacts } from "../actors/rescue.js";

// ---- Showing the result ----
// Engine events -> log lines [class, text]. Classes match what sfx.js and style.css know: "dice ok", "dice no", "dice".
export function logLines(events) {
  const out = [];
  for (const ev of events || []) {
    if (ev.msg) out.push([ev.act === "journal" ? "n" : ev.act === "plan" ? "dice" : ev.act === "goto" ? (ev.ok ? "dice" : "dice no") : ev.ok ? "dice ok" : "dice no", ev.msg]);
    for (const n of ev.notes || []) out.push(["dice no", n]);
    for (const n of ev.gains || []) out.push(["dice ok", n]);
  }
  return out;
}
// Engine events -> playback steps for the UI: walk (along the trail), work (in place, with a progress bubble) and say (log lines).
// walk and work carry the clock and vitals at both ends and a duration in ms; the whole playback is squeezed under PLAY_MAX_MS.
export const WORK = { forage: "Foraging", fish: "Fishing", hunt: "Hunting", chop: "Chopping wood", gather: "Gathering stones", drink: "Drinking", boil: "Boiling water", fill: "Filling containers", eat: "Eating", cook: "Cooking", fire: "Lighting a fire", stoke: "Stoking the fire", shelter: "Building a shelter", sleep: "Sleeping", treat: "Treating", signal: "Signalling", flash: "Flashing the mirror", respects: "Paying respects", spear: "Carving a spear", bed: "Making a bed", rack: "Building a rack", dry: "Hanging food to dry", collect: "Collecting dried food", set: "Setting a trap", check: "Checking traps", search: "Searching", make: "Making", repair: "Mending", wear: "Dressing", strip: "Undressing", hut: "Building a hut", expand: "Expanding the tent", insulate: "Insulating the tent", storage: "Digging a storage pit", stash: "Stashing food", retrieve: "Fetching stored food", firepit: "Building a firepit", hearth: "Upgrading the fireplace", lookout: "Building a lookout", climb: "Climbing the lookout", garden: "Clearing a garden plot", plant: "Planting berries", harvest: "Harvesting berries", bench: "Building a workbench", dig: "Digging clay", salt: "Boiling seawater", cure: "Salting food", light: "Lighting a torch", raft: "Building the raft", enlarge: "Enlarging the raft", launch: "Launching the raft", feed: "Feeding the dog", call: "Calling the dog", stay: "Telling the dog to stay", wait: "Waiting" };
// Pacing: about 1.1 s per tile walked; work takes 3.5 s plus 3 s per hour of game time (a campfire,
// 3 hours, is about 12.5 s), and each batch of log lines gets a beat to land (SAY_MS) instead of
// flashing past. One step is capped, and the whole playback is squeezed under PLAY_MAX_MS when a
// plan is long (a tap on the world skips it anyway). Slowed game-wide so actions and their
// animations read as happening, not as instant results.
export const STEP_MS = 1100, WALK_MAX_MS = 26000, WORK_BASE_MS = 3500, WORK_TICK_MS = 3000, WORK_MAX_MS = 26000, SAY_MS = 800, PLAY_MAX_MS = 300000;
// The Pace setting scales every walk, job and line beat (Slow, Normal, Fast; Fast is about the old Normal).
export const PACE = { slow: 2, normal: 1, fast: 0.5 };
// Gentle ease in and out for a walk (half way between linear and smoothstep), so the castaway sets off and arrives instead of gliding.
export const ease = p => { const q = Math.max(0, Math.min(1, p)); return q + (q * q * (3 - 2 * q) - q) * 0.5; };
// Whether playback is skipped. The phone's reduce-motion setting is NOT a reason: walking and work are the game, not decoration (that setting only
// drops the fades and the weather overlay, in the stylesheet). Skipped for ?fast, a hidden page, or no animation frames.
export const instantPlayback = ({ fast, frames, hidden } = {}) => !!fast || !frames || !!hidden;
export function timeline(events, trail, start, seed = 1, pace = "normal") {
  const k = PACE[pace] || 1;
  const out = [];
  let at = 0, t = start.t, v = start.v;
  for (const [n, ev] of (events || []).entries()) {
    const end = { t1: ev.t ?? t, v1: ev.v || v }, to = ev.at ?? at;
    if (to > at) out.push({ kind: "walk", trail: trail.slice(at, to + 1), t0: t, v0: v, ...end, predator: !!ev.predator, ms: Math.round(k * Math.min(WALK_MAX_MS, (to - at) * STEP_MS)) });
    else if (end.t1 > t) out.push({ kind: "work", act: ev.act, ...(ev.item ? { item: ev.item } : {}), label: WORK[ev.act] || "Resting", t0: t, v0: v, ...end, predator: !!ev.predator, ms: Math.round(k * Math.min(WORK_MAX_MS, WORK_BASE_MS + (end.t1 - t) * WORK_TICK_MS)), tickMs: Math.round(k * STEP_MS), ok: !!ev.ok, stages: Steps.stagesFor(ev.act, { seed: seed * 31 + t * 7 + n, ticks: end.t1 - t, ok: !!ev.ok, label: WORK[ev.act] }) });
    at = to; t = end.t1; v = end.v1;
    const lines = logLines([ev]);
    if (lines.length) out.push({ kind: "say", lines, ms: Math.round(k * SAY_MS) });
  }
  const total = out.reduce((n, s) => n + (s.ms || 0), 0);
  if (total > PLAY_MAX_MS) for (const s of out) if (s.ms) { s.ms = Math.round(s.ms * PLAY_MAX_MS / total); if (s.tickMs) s.tickMs = Math.round(s.tickMs * PLAY_MAX_MS / total); }
  return out;
}
// The same events as one line for the AI's history, so the next turn knows what really happened.
export function outcome(events, g, world, max = 420) {
  const bits = [];
  for (const ev of events || []) { if (ev.msg) bits.push(ev.msg); for (const n of ev.notes || []) bits.push(n); }
  const body = bits.join(" ") || "nothing happened";
  return " [ENGINE: " + (body.length > max ? body.slice(0, max) + "..." : body) + " Now: " + Sv.statusText(g, world) + "]";
}
// A command the player gave without the AI (a tap): an act name ("fish"), {to: kind} or {x, y} for a walk. Returns a safe plan or null.
export function localPlan(cmd, world) {
  const step = typeof cmd === "string" ? { act: cmd } : cmd && typeof cmd === "object" ? { ...cmd, act: cmd.act || "goto" } : null;
  if (!step) return null;
  const plan = Sv.sanitizePlan({ steps: [step] }, world);
  return plan.steps.length ? plan : null;
}
// The pair of history messages for a local action, so the next AI turn knows what happened without an AI call now.
export const localHistory = (label, events, g, world) => [
  { role: "user", content: "PLAYER (tapped, no AI): " + str(label, 80) },
  { role: "assistant", content: outcome(events, g, world).trim() }
];
export function endText(g, mode) {
  const party = Array.isArray(g.actors) && g.actors.length > 1;
  if (!party) return g.escaped ? (g.cause === "rescued by raft" ? "You sail beyond the horizon and a ship finds you. You are rescued!" : "A ship answers your signal fires. You are rescued!")
    : "You did not survive: you " + (g.cause || "died") + "." + (mode === "permadeath" ? " This castaway is gone for good." : "");
  // Party ending (C6): who boarded, who stayed, who died, and the dog.
  const f = endingFacts(g), bits = [];
  const names = list => list.length > 1 ? list.slice(0, -1).join(", ") + " and " + list.at(-1) : list[0] || "";
  if (g.escaped) {
    bits.push(g.cause === "rescued by raft" ? "You sail beyond the horizon and a ship finds you. You are rescued!"
      : "A ship answers your signal. You are rescued!");
    const others = f.boarded.filter(n => n !== g.char?.name);
    if (others.length) bits.push(names(others) + " boarded with you.");
    if (f.dog) bits.push("The dog made it aboard too.");
    if (f.left.length) bits.push(names(f.left) + (f.left.length > 1 ? " were" : " was") + " left behind on the island.");
    if (f.deserted?.length) bits.push(names(f.deserted) + " had already deserted the party.");
  } else {
    bits.push("The party did not survive: you " + (g.cause || "died") + ".");
    if (f.boarded.length) bits.push(names(f.boarded) + (f.boarded.length > 1 ? " were" : " was") + " taken off the island earlier.");
    if (f.left.length) bits.push(names(f.left) + (f.left.length > 1 ? " remain" : " remains") + " on the island.");
    if (f.deserted?.length) bits.push(names(f.deserted) + " had deserted the party.");
  }
  for (const d of f.died) if (g.escaped || d.name !== g.char?.name) bits.push(d.name + " " + d.cause + ".");
  if (mode === "permadeath" && !g.escaped) bits.push("This party is gone for good.");
  return bits.join(" ");
}

