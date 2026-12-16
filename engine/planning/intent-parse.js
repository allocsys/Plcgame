// Intent parsing (plan.md R4.3): strict on purpose — every part of the command must match in
// full, typos mended only when unambiguous. Anything else returns null and goes to the AI.
import Sv from "../index.js";
import { PLACES, CLOTHES, ACTS, GOTO, GOTO_HI, MAKE, MAKE_BOX, BOX_ITEM, REPAIR, WEAR, STRIP, LEAD, NUMBERS, ITEM, FROM, COUNT, UNTIL, num, enough } from "./intent-patterns.js";

export function exact(c) {
  let m = c.match(COUNT);
  if (m) return enough(FROM[ITEM[m[2]]], ITEM[m[2]], num(m[1]), false);
  m = c.match(UNTIL);
  if (m) {
    const base = exact(m[1]);
    if (!base || base.want) return null;
    // Without a named item the act's usual one is meant ("fish until I have 3").
    return enough(base.act, m[3] ? ITEM[m[3]] : Sv.YIELDS[base.act]?.[0], num(m[2]), true);
  }
  const hit = ACTS.find(([, re]) => re.test(c));
  if (hit) {
    if (hit[2]) return { act: hit[0], ...hit[2] };
    const meal = { stew: "stew", soup: "soup", broth: "soup", "berry jam": "jam", jam: "jam", "trail mix": "trailmix", "herb tea": "tea", tea: "tea" };
    const name = Object.keys(meal).sort((a, b) => b.length - a.length).find(k => c.endsWith(k));
    return name ? { act: hit[0], item: meal[name] } : { act: hit[0] };
  }
  if ((m = c.match(GOTO))) return { act: "goto", to: PLACES[m[1]] };
  if ((m = c.match(GOTO_HI))) return { act: "goto", to: PLACES[m[1] || m[2]] };
  if ((m = c.match(MAKE_BOX))) return { act: "make", item: BOX_ITEM[m[1].split(" ").at(-1)] };
  if ((m = c.match(REPAIR))) {
    if (!m[1]) return { act: "repair" };
    if (m[1] === "clothes") return { act: "repair", item: "body" };
    const tool = m[1] === "sewing kit" ? "needle" : ["spear", "axe", "knife", "line", "hammer", "saw", "shovel", "rod", "bow", "needle", "mortar"].find(k => m[1].includes(k));
    return { act: "repair", item: tool || CLOTHES[m[1]] };
  }
  if ((m = c.match(MAKE))) { const k = CLOTHES[m[1]]; return Sv.GARMENTS[k].make ? { act: "make", item: k } : null; }
  if ((m = c.match(WEAR))) return { act: "wear", item: CLOTHES[m[1] || m[2]] };
  if ((m = c.match(STRIP))) return { act: "strip", item: m[2] ? (m[2] === "headgear" ? "head" : "body") : CLOTHES[m[1] || m[3]] };
  return null;
}


// ---- Typos ----
// The vocabulary is read from the command patterns themselves, so a new synonym is typo-tolerant the day it is added. A word of 4+
// letters that is not a known word, starts like one, and is one slip (two for words of 8+ letters) from exactly one is read as it.
// A word equally close to two known words is left alone. Only the whole clause matching a pattern counts in the end, so this cannot
// turn chatter into a command on its own.
const VOCAB = new Set([PLACES, CLOTHES, ITEM, NUMBERS].flatMap(o => Object.keys(o).join(" ").match(/[a-z]{4,}/g) || [])
  .concat([...ACTS.map(a => a[1]), GOTO, MAKE, MAKE_BOX, REPAIR, WEAR, STRIP, COUNT, UNTIL].flatMap(re => re.source.match(/[a-z]{4,}/g) || [])));
// Damerau-Levenshtein (adjacent swaps count as one slip), stopping early once every cell is past the limit.
function slips(a, b, max) {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let p2 = null, p1 = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++) {
      row[j] = Math.min(p1[j] + 1, row[j - 1] + 1, p1[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) row[j] = Math.min(row[j], p2[j - 2] + 1);
    }
    if (Math.min(...row) > max) return max + 1;
    p2 = p1; p1 = row;
  }
  return p1[b.length];
}
function mend(w) {
  if (w.length < 4 || VOCAB.has(w) || !/^[a-z]+$/.test(w)) return w;
  const max = w.length >= 8 ? 2 : 1;
  let best = max + 1, hits = [];
  for (const v of VOCAB) {
    if (v[0] !== w[0]) continue;
    const d = slips(w, v, max);
    if (d < best) { best = d; hits = [v]; } else if (d === best && d <= max) hits.push(v);
  }
  return hits.length === 1 ? hits[0] : w;
}
export const fix = c => c.split(" ").map(mend).join(" ");


// "hunt, run if it charges": a clause that only says what to do when a boar charges sets the stance of the hunt before it.
const STANCES = [["fight", "fight|attack|stand (?:my|your) ground|(?:fight|hit) (?:it|back)"], ["flee", "run(?: away)?|flee|escape|back off|run for it|bhaag(?:o| jao| jana)"]]
  .map(([k, p]) => [k, new RegExp("^(?:" + p + ")(?: from it)? (?:if|when|in case|agar) (?:it|the boar|that|a boar|the pig|wo|woh) (?:charges|attacks|chases me|comes at me|notices me|sees me)$")]);
const stanceOf = c => (STANCES.find(([, re]) => re.test(c)) || [])[0] || null;

function step(clause) {
  const c = clause.replace(LEAD, "").replace(/(?: (?:please|now))+$/, "");
  return exact(c) || exact(fix(c));
}

// Returns { narration: "", route: [], steps } or null when the command is not plain.
export function parse(text) {
  const t = String(text || "").toLowerCase().replace(/\u2019/g, "'").replace(/\s+/g, " ").trim();
  if (!t || t.length > 120 || /[?"\[\]:]/.test(t)) return null;
  const clauses = t.split(/[,;.!]|\band\b|\bthen\b|\baur\b|\bphir\b/).map(c => c.trim()).filter(Boolean);
  if (!clauses.length || clauses.length > Sv.MAX_STEPS) return null;
  const steps = [];
  for (const c of clauses) {
    const k = stanceOf(c.replace(LEAD, ""));
    if (!k) { steps.push(step(c)); continue; }
    const last = steps[steps.length - 1];
    // Only a hunt takes a stance, and it takes one: a second, different one is for the AI to sort out.
    if (!last || last.act !== "hunt" || last.fight || last.flee) return null;
    last[k] = true;
  }
  return steps.includes(null) ? null : { narration: "", route: [], steps };
}

