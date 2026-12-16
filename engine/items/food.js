// Food from items.js: the food list, raw and perishable kinds, combined recipes,
// what a portion gives (EAT), and pack helpers. Batches live in spoilage.js.
import Items from "./items.js";

// ---- State ----
// Everything about items comes from items.js.
export const FOOD = Object.keys(Items).filter(k => Items[k].eat).sort((a, b) => Items[a].eat.order - Items[b].eat.order);

export const emptyInv = () => Object.fromEntries(Object.keys(Items).map(k => [k, 0]));

export const RAW = Object.keys(Items).filter(k => Items[k].eat?.cooksTo);

// Food that rots is kept in batches: batches[k] = [[count, time stocked], ...] oldest first, at most MAX_BATCHES (the two oldest merge,
// keeping the older time, so a new catch never inherits an old stock's age and an old one is never freshened by topping up).
// inv[k] stays the total; stock() and unstock() below keep the two in step.
export const PERISH = Object.keys(Items).filter(k => Items[k].life);

// Combined-ingredient recipes (brainstorm 3), cooked by the `cook` act with the recipe named
// ({"act":"cook","item":"stew"}); plain cook still cooks all raw food. One entry per meal item in
// items.js (gain, life, thirst/warmth/care/wellFed live there): needs are pack ingredients, spent
// oldest-batch-first; alt is a choice of ingredient sets (the one he can most nearly make is used);
// water is drinks of water (carried dirty counts: it boils in the pot; else a source underfoot);
// vessel needs a pot or bamboo flask to boil in (a clay pot is the proper tool: soup and tea will
// not brew in a shell, and dirty water is made safe by the cooking). Trail mix needs no fire.
export const RECIPES = {
  stew: { name: "stew", needs: { meat: 1, berries: 1 }, fire: true, info: "1 meat and 1 berries at a fire; +62 hunger and a long well-fed feeling" },
  soup: { name: "soup", alt: [{ fish: 1, herbs: 1 }, { crab: 1, herbs: 1 }], water: 1, fire: true, vessel: true, info: "1 fish or crab, 1 herbs and water, boiled in a pot or flask at a fire; +52 hunger, +20 thirst, and kind to the ill" },
  jam: { name: "berry jam", needs: { berries: 2, salt: 1 }, fire: true, info: "2 berries and 1 salt at a fire; keeps about fifteen days" },
  trailmix: { name: "trail mix", needs: { dried: 1, berries: 1 }, fire: false, info: "1 dried food and 1 berries mixed in the pack, no fire; +46 hunger, keeps about ten days" },
  tea: { name: "herb tea", needs: { herbs: 1 }, water: 1, fire: true, vessel: true, info: "1 herbs and water, boiled in a pot or flask at a fire; +30 thirst and a remedy for illness" }
};

// The ingredient set a recipe would use from this pack: for alt recipes, a set he can make, else
// the one he is closest to (most ingredients in hand, first wins ties).
export function recipeNeeds(s, k) {
  const d = RECIPES[k]; if (!d) return null;
  if (d.needs) return d.needs;
  const score = set => Object.entries(set).reduce((n, [m, c]) => n + Math.min(s.inv?.[m] || 0, c), 0);
  return [...d.alt].sort((a, b) => score(b) - score(a))[0];
}

// What a recipe still lacks from the pack alone (water and fire are the act's own checks):
// [{ item, n }] missing, empty when the ingredients are all in hand.
export const recipeMissing = (s, k) => Object.entries(recipeNeeds(s, k) || {})
  .filter(([m, c]) => (s.inv?.[m] || 0) < c).map(([item, c]) => ({ item, n: c - (s.inv?.[item] || 0) }));

export const canRecipe = (s, k) => !!RECIPES[k] && !recipeMissing(s, k).length;

export const MAX_BATCHES = 4, MAX_RACKS = 3, DRY_TICKS = 24, SMOKE_TICKS = 8;

export const emptyBatches = () => Object.fromEntries(PERISH.map(k => [k, []]));

// What one portion of each food gives, and the chance that eating it raw makes you ill.
export const RAW_RISK = 0.4;

export const EAT = Object.fromEntries(FOOD.map(k => [k, { gain: Items[k].eat.gain, risk: Items[k].eat.cooksTo ? Items[k].eat.risk ?? RAW_RISK : 0 }]));

export const foodName = k => Items[k]?.name ? Items[k].name.toLowerCase() : k;

// ---- Executing one act ----
export const bestFood = s => FOOD.find(f => s.inv[f] > 0) || null;

export const raw = s => RAW.reduce((n, k) => n + s.inv[k], 0);
