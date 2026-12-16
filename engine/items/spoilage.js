// Spoilage and batches: perishable food ages in batches, oldest first; drying racks
// and smoking. inv[k] stays the total; stock()/unstock() keep the two in step.
import Ch from "../character/character.js";
import { DAY_LEN } from "../core/clock.js";
import { wx } from "../core/weather.js";
import { MAX_BATCHES, PERISH, RAW, RAW_RISK, emptyBatches } from "./food.js";
import Items from "./items.js";
import { SPOIL_RISK, sickRisk } from "./water.js";

// Age of the oldest portion carried (0 when there is none, or none batched), and whether it has turned risky.
export const stockAge = (s, k) => { const b = s.batches?.[k]?.[0]; return b ? Math.max(0, s.time - b[1]) : 0; };

export const spoiled = (s, k) => Items[k]?.life?.risky != null && stockAge(s, k) >= Items[k].life.risky / wx(s).spoil; // heat turns food sooner, a cold snap keeps it

// The pack warns when the oldest portion is risky, or within half a day of rotting away.
export const goingOff = (s, k) => !!Items[k]?.life && s.inv[k] > 0 && (spoiled(s, k) || stockAge(s, k) >= Items[k].life.gone / wx(s).spoil - DAY_LEN / 2);

export const foodRisk = (s, k) => {
  const base = (RAW.includes(k) ? Items[k].eat.risk ?? RAW_RISK : 0) + (spoiled(s, k) ? SPOIL_RISK : 0);
  return base ? sickRisk(s, base * Math.max(0.4, 1 - 0.06 * Ch.levelOf(s.xp?.cooking))) : 0;
};

// Add portions to the pack, stamped as their own batch (perishables only; the rest is just a count). Portions past the 99 cap are lost.
// `at` is when the food was got, when that is not now: a trap's catch is stamped when it was caught, so it ages in the trap, not from the check.
export function stock(s, k, n, at = s.time) {
  const add = Math.max(0, Math.min(n, 99 - s.inv[k]));
  s.inv[k] += add;
  if (!add || !PERISH.includes(k)) return;
  if (!s.batches) s.batches = emptyBatches();
  const list = s.batches[k] = (s.batches[k] || []).map(b => [...b]), same = list.find(b => b[1] === at);
  if (same) same[0] += add; else { list.push([add, at]); list.sort((a, b) => a[1] - b[1]); } // oldest first, even when the catch is older than the pack
  while (list.length > MAX_BATCHES) { list[0][0] += list[1][0]; list.splice(1, 1); }
}

// Take portions out, oldest first. Returns how many were taken (fewer only when the pack holds fewer).
export function unstock(s, k, n) {
  const take = Math.max(0, Math.min(n, s.inv[k]));
  s.inv[k] -= take;
  let left = take;
  const list = s.batches?.[k] ? s.batches[k] = s.batches[k].map(b => [...b]) : null;
  while (left > 0 && list?.length) { const got = Math.min(list[0][0], left); list[0][0] -= got; left -= got; if (!list[0][0]) list.shift(); }
  return take;
}

export const rackAt = (s, x, y) => (s.racks || []).some(([a, b]) => a === x && b === y);

// A burning fire beside a rack smokes what hangs on it, rain or not.
export const smoking = s => (s.racks || []).some(([x, y]) => (s.fires || []).some(f => f.until > s.time && Math.abs(f.x - x) + Math.abs(f.y - y) <= 1));
