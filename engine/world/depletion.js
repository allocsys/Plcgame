// Depletion: ground, trees, shoals and game run out and grow back over time.
// Saved as s.used, so nothing needs updating per tick.
import { partySize } from "../actors/actor.js";
import { clamp, isInt } from "../core/util.js";

// ---- Depletion ----
// Ground, trees, shoals and game run out. Each success takes one unit from that tile; a unit grows back every `back` ticks. Saved as
// s.used = { "act:x,y": [units taken, time of the last take] }, so nothing needs updating per tick.
// Party scaling (Companion C2): stocks are shared, so a bigger party draws on the same tiles. Capacity scales with the living
// party (cap x N: a tile holds a burst for everyone), regrowth a little slower than the party (x1 / x1.75 / x2.5 for 1/2/3
// actors), so per-capita sustainable draw is 1 / 0.875 / 0.833 of lone-hero — mild pressure the extra hands and the shared
// fire/shelter economies pay for, neither impossible nor trivial. Haul per actor is unchanged: each actor carries their own,
// so total haul scales with whoever is working. A lone hero (or a state with no actors[]) is exactly the old numbers.
export const STOCKS = { forage: { cap: 4, back: 12 }, chop: { cap: 6, back: 16 }, fish: { cap: 6, back: 8 }, hunt: { cap: 3, back: 24 }, gather: { cap: 6, back: 48 }, dig: { cap: 6, back: 48 } };
export const REGROWTH_PER_EXTRA = 0.75; // each extra living actor adds this share of lone-hero regrowth

export const stockCap = (s, act) => STOCKS[act] ? STOCKS[act].cap * partySize(s) : 0;
export const stockBack = (s, act) => STOCKS[act] ? STOCKS[act].back / (1 + REGROWTH_PER_EXTRA * (partySize(s) - 1)) : 0;

const MAX_USED = 200;

export const usedAt = (s, act, x, y) => {
  const u = s.used?.[act + ":" + x + "," + y];
  return u ? Math.max(0, u[0] - Math.max(0, s.time - u[1]) / stockBack(s, act)) : 0;
};

export const spent = (s, act, x, y) => !!STOCKS[act] && usedAt(s, act, x, y) > stockCap(s, act) - 1; // not a whole unit left

// 0 while at least half is left, up to 0.5 as the last of it goes: thinner pickings before it runs out.
export const thinned = (s, act, x = s.x, y = s.y) => STOCKS[act] ? Math.max(0, usedAt(s, act, x, y) / stockCap(s, act) - 0.5) : 0;

export function take(s, act, x = s.x, y = s.y) {
  if (!STOCKS[act]) return;
  const used = { ...s.used, [act + ":" + x + "," + y]: [usedAt(s, act, x, y) + 1, s.time] };
  const keys = Object.keys(used);
  if (keys.length > MAX_USED) for (const k of keys.sort((a, b) => used[a][1] - used[b][1]).slice(0, keys.length - MAX_USED)) delete used[k];
  s.used = used;
}

export const cleanUsed = (v, time) => Object.fromEntries(Object.entries(v && typeof v === "object" ? v : {})
  .filter(([k, u]) => /^(forage|chop|fish|hunt|gather|dig):\d+,\d+$/.test(k) && Array.isArray(u) && Number.isFinite(u[0]) && u[0] > 0 && isInt(u[1]))
  .slice(-MAX_USED).map(([k, u]) => [k, [Math.min(u[0], 20), clamp(u[1], 0, time)]]));

export const SPENT_MSG = { forage: "This patch is picked clean.", chop: "There is no loose wood left here.", fish: "This stretch is fished out.", hunt: "The game has moved off from here.", gather: "There are no loose stones left here.", dig: "The clay here is dug out." };
