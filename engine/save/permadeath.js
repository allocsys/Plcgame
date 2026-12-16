// Permadeath and legacy (plan.md R4.2): locked saves, the dead castaway's journal and record,
// the gap before the next castaway, continuing on the same island, and finds.
import Sv from "../index.js";
import Ch from "../character/character.js";
import Mem from "../story/memory.js";
import { startMarks } from "../story/narration.js";
import { SAVE_V, MAX_LOG, MAX_LEGACY, str } from "./format.js";

// ---- Permadeath and legacy ----
// In a permadeath game a death is final: the save is locked (no commands, no reload to an earlier moment: only the one autosave exists).
// A new castaway can then wash up on the same island days to months later and may find the old camp, its journal and its remains.
export const cleanLegacy = l => (Array.isArray(l) ? l : []).filter(r => r && typeof r === "object").slice(-MAX_LEGACY).map(r => ({
  name: str(r.name, 30), bg: Object.hasOwn(Ch.BACKGROUNDS, r.bg) ? r.bg : "castaway", age: Ch.clean({ age: r.age }).age,
  days: Number.isInteger(r.days) && r.days > 0 ? Math.min(r.days, 99999) : 1, cause: str(r.cause, 60) || "died", journal: (Array.isArray(r.journal) ? r.journal : []).map(t => str(t, 160)).filter(Boolean).slice(0, 6)
}));
export const isLocked = save => !!save && save.mode === "permadeath" && !!save.g && save.g.over === true && save.g.escaped !== true;
// What the next castaway can read in the dead one's journal: who they were, what they got good at, their last story lines. Built from the save, no AI.
export function journalOf(save) {
  const g = save.g, c = g.char, name = c.name || "a castaway";
  const head = ["I woke on the shore of this island. I am " + name + ", " + c.age + ", " + Ch.BACKGROUNDS[c.bg].name.toLowerCase() + "."];
  const best = Ch.SKILLS.map(k => [k, Ch.levelOf(g.xp?.[k])]).filter(([, n]) => n > 0).sort((a, b) => b[1] - a[1])[0];
  if (best) head.push("I have got good at " + best[0] + " (level " + best[1] + ").");
  const story = (save.log || []).filter(e => e[0] === "n").slice(-3).map(e => e[1].slice(0, 140));
  // Party permadeath (C6): the journal names the party's dead and rescued;
  // the run locked only when nobody was left, so this is the whole party.
  const party = (g.actors || []).length > 1 ? (g.actors || []).slice(1).map(a =>
    (a.char?.name || "A companion") + (a.hp <= 0 ? " " + (a.deathCause || "died") : a.fate === "rescued" ? " was taken off the island" : a.fate === "deserted" ? " deserted the party" : " was left on the island") + ".") : [];
  return [...head, ...party, ...story].slice(0, 6).concat("The last page is dated day " + Sv.dayNum(g.time) + ".");
}
export const deathRecord = save => ({ name: save.g.char.name, bg: save.g.char.bg, age: save.g.char.age, days: Sv.dayNum(save.g.time), cause: save.g.cause || "died", journal: journalOf(save) });
// How long the island waits: a few days, weeks or months. The exact number is rolled from the world, so the same death always gives the same gap.
export const GAPS = { days: [3, 9, "A few days later"], weeks: [14, 40, "Weeks later"], months: [60, 150, "Months later"] };
export function rollGap(kind, world, prev) {
  const [lo, hi] = GAPS[Object.hasOwn(GAPS, kind) ? kind : "weeks"];
  return lo + Math.floor(Sv.seeded((world.seed || 1) + (prev?.time || 0))() * (hi - lo + 1));
}
export const gapText = days => days < 10 ? GAPS.days[2] : days < 60 ? GAPS.weeks[2] : GAPS.months[2];
// A locked permadeath save + a new character -> the next save on the same island. Returns null if the save is not locked.
export function continueLegacy(save, char, gapDays) {
  if (!isLocked(save)) return null;
  const rec = deathRecord(save), g = Sv.legacyGame(save.world, char, save.g, gapDays, rec.journal);
  const days = Math.round((g.time - save.g.time) / Sv.DAY_LEN), who = rec.name || "A castaway";
  const past = who + " (" + Ch.BACKGROUNDS[rec.bg].name.toLowerCase() + ", age " + rec.age + ") lasted " + rec.days + " day" + (rec.days > 1 ? "s" : "") + " and " + rec.cause + "." + (save.mem?.summary ? " " + save.mem.summary : "");
  return {
    v: SAVE_V, name: "", mode: "permadeath", legacy: [...save.legacy, rec].slice(-MAX_LEGACY), world: save.world, g, ...startMarks(g, save.world),
    log: [...save.log, ["n", gapText(days) + ": day " + Sv.dayNum(g.time) + ". A new castaway washes ashore."]].slice(-MAX_LOG), h: [], mem: Mem.carry(save.mem, past), choices: []
  };
}
// The finds in a turn's events (camps found), and the facts they add to the story memory.
export const finds = events => (events || []).filter(e => e.act === "find" && (e.camp || e.site));
export const campFacts = list => list.filter(e => e.camp).map(e => ("Found the old camp of " + e.camp.who + ", who " + e.camp.cause + " on day " + e.camp.days + ".").slice(0, 120));
// The lead a find leaves in the story memory: a camp's story, or what a site is good for.
export const findFacts = list => [...campFacts(list), ...list.filter(e => e.site && Sv.SITES[e.site]).map(e => Sv.SITES[e.site].lead.slice(0, 120))];

