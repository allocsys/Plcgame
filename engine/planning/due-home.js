// Planner due checks, home and season (plan.md R4.3): buildings kept in use, putting food
// by before winter, the dog, and a combined-ingredient recipe. Each returns a step first, or null.
import Items from "../items/items.js";
import Mood from "../character/mood.js";
import { temper } from "./needs.js";
import { HANG_RANGE } from "./due-stores.js";

// Buildings kept in use, once a command (survival.js keeps the flag), each a short walk away at most:
// hungry with nothing ready to eat, he fetches stored food or harvests a ripe plot before looking
// elsewhere; with a surplus in the pack and a pit near, he stashes it to age slowly; an empty plot
// and berries to spare, he plants. Building one unasked is never done: that is ordered.
const BUILD_SKIP = ["stash", "retrieve", "plant", "harvest", "hut", "expand", "insulate", "storage", "firepit", "hearth", "lookout", "garden", "bench", "dig", "climb", "eat", "cook", "sleep", "goto", "drink", "boil", "fill", "raft", "enlarge", "launch", "flash", "respects", "light", "salt", "cure"];
const BUILD_RANGE = 6;
export function buildingDue(s, act, goal, q) {
  if (!q.acts[act]?.labour || BUILD_SKIP.includes(goal)) return null;
  const ready = Object.keys(Items).some(k => Items[k].eat && !Items[k].eat.cooksTo && s.inv[k] > 0);
  const stored = (s.stores || []).reduce((n, t) => n + Object.values(t.food || {}).reduce((m, list) => m + list.reduce((a, b) => a + b[0], 0), 0), 0);
  const ripe = (s.gardens || []).some(t => t.planted != null && s.time >= t.done);
  if (s.hunger < 50 && !ready && stored > 0 && q.within(s, "storage", BUILD_RANGE))
    return { say: temper(s) + "I'm hungry, and there is food in the storage pit, so I fetch it first.", steps: [{ act: "retrieve" }] };
  if (ripe && (s.hunger < 65 || (s.gardens || []).some(t => t.planted != null && s.time >= t.done + 72)) && q.within(s, "garden", BUILD_RANGE))
    return { say: temper(s) + "The berries in the garden are ripe, so I harvest them first.", steps: [{ act: "harvest" }] };
  const carried = Object.keys(Items).filter(k => Items[k].eat).reduce((n, k) => n + (s.inv[k] || 0), 0);
  const room = (s.stores || []).some(t => Object.values(t.food || {}).reduce((m, list) => m + list.reduce((a, b) => a + b[0], 0), 0) < 12);
  if (s.hunger >= 55 && carried >= 6 && room && q.within(s, "storage", BUILD_RANGE))
    return { say: temper(s) + "I have more food than I need, so I stash it in the pit where it keeps longer.", steps: [{ act: "stash" }] };
  if (s.hunger >= 50 && s.inv.berries >= 4 && (s.gardens || []).some(t => t.planted == null) && q.within(s, "garden", BUILD_RANGE))
    return { say: temper(s) + "The garden plot is empty and I have berries to spare, so I plant some first.", steps: [{ act: "plant" }] };
  return null;
}

// Putting food by before winter. In autumn a smaller surplus than hangDue/buildingDue wait for is salted,
// hung or stashed before hard work: raw food from 2 portions (salt in hand first, else a rack in reach),
// carried food from 4 into a storage pit with room. Once a command (survival.js keeps the flag), and only
// in autumn, so the rest of the year the usual thresholds rule.
const STOCK_SKIP = ["dry", "collect", "rack", "eat", "cook", "sleep", "goto", "fill", "drink", "boil", "cure", "salt", "stash", "retrieve"];
export function seasonDue(s, act, goal, q) {
  if (!q.acts[act]?.labour || STOCK_SKIP.includes(goal) || q.season?.(s) !== "autumn" || s.hunger < 40) return null;
  const raw = Object.keys(Items).filter(k => Items[k].eat?.cooksTo).reduce((n, k) => n + (s.inv[k] || 0), 0);
  if (raw >= 2 && s.inv.salt >= Math.ceil(raw / 3))
    return { say: temper(s) + "Winter is coming, so I salt this surplus while I can.", steps: [{ act: "cure" }] };
  if (raw >= 2 && q.within?.(s, "rack", HANG_RANGE))
    return { say: temper(s) + "Winter is coming, so I hang this surplus on the rack to dry.", steps: [{ act: "dry" }] };
  const carried = Object.keys(Items).filter(k => Items[k].eat).reduce((n, k) => n + (s.inv[k] || 0), 0);
  const room = (s.stores || []).some(t => Object.values(t.food || {}).reduce((m, list) => m + list.reduce((a, b) => a + b[0], 0), 0) < 12);
  if (carried >= 4 && room && q.within?.(s, "storage", BUILD_RANGE))
    return { say: temper(s) + "Winter is coming, so I stash this food in the pit where it keeps longer.", steps: [{ act: "stash" }] };
  return null;
}

// The dog, kept fed from the surplus and treated when badly hurt. He is fed only when the pack
// holds at least four portions and the castaway himself is not hungry, so the planner never
// starves the man for the dog; a wild dog is never fed unasked (taming is the player's choice).
// Once a command (survival.js keeps the flag).
const DOG_SKIP = ["feed", "eat", "cook", "sleep", "goto", "call", "stay", "treat", "drink", "boil", "fill"];
export function dogDue(s, act, goal, q) {
  if (!q.acts[act]?.labour || DOG_SKIP.includes(goal)) return null;
  const d = s.dog;
  if (!d || !["taming", "tamed"].includes(d.state) || !(d.hp > 0)) return null;
  const near = d.following || (q.within ? q.within(s, "dog", 6) : false);
  if (!near) return null;
  if (d.injury >= 2 && !s.injury && !s.illness && (s.inv.medicine > 0 || s.inv.herbs > 0))
    return { say: temper(s) + (d.name || "The dog") + " is badly hurt, so I treat him first.", steps: [{ act: "treat", item: "dog" }] };
  const portions = Object.keys(Items).filter(k => Items[k].eat).reduce((n, k) => n + (s.inv[k] || 0), 0);
  if (d.hunger < 35 && portions >= 4 && s.hunger >= 40)
    return { say: temper(s) + (d.name || "The dog") + " is hungry and I have food to spare, so I feed him.", steps: [{ act: "feed" }] };
  return null;
}

// A combined-ingredient recipe, once a command (survival.js keeps the flag), in two cases only,
// so it can never eat the day or the last of the food: (1) he is ill and broth or herb tea can be
// made from what is in the pack (remedy care; tea first when he is not hungry, soup when he is),
// and no care is already on him; (2) spirits are low or hunger is coming on, the pack holds a
// surplus (four or more portions, so the recipe never takes his last meal), a recipe's ingredients
// are in hand, and a fire burns or wood for one is carried (trail mix needs neither). The meal is
// cooked and eaten before hard work; pressing needs still interrupt everything else as usual.
const RECIPE_SKIP = ["cook", "eat", "treat", "sleep", "goto", "drink", "boil", "fill", "wait", "raft", "enlarge", "launch", "flash", "respects"];
// Ingredient sets mirrored from survival.js RECIPES (the planner cannot require survival.js: it requires the planner).
const RECIPE_NEEDS = { stew: [{ meat: 1, berries: 1 }], soup: [{ fish: 1, herbs: 1 }, { crab: 1, herbs: 1 }],
  trailmix: [{ dried: 1, berries: 1 }], tea: [{ herbs: 1 }] };
const recipeInHand = (s, k) => RECIPE_NEEDS[k].some(set => Object.entries(set).every(([m, n]) => (s.inv[m] || 0) >= n));
export function recipeDue(s, act, goal, q) {
  if (!q.acts[act]?.labour || RECIPE_SKIP.includes(goal)) return null;
  const fireReady = q.fireNear?.(s) || s.inv.wood >= q.WOOD.fire;
  const vessel = (s.inv.pot || 0) + (s.inv.flask || 0) > 0;
  const water = (s.water?.clean || 0) + (s.water?.dirty || 0) > 0 || q.atWater?.(s);
  if (s.illness > 0 && !(s.sick?.careUntil > s.time) && fireReady && vessel && water) {
    const remedy = s.hunger < 70 && recipeInHand(s, "soup") ? "soup" : recipeInHand(s, "tea") ? "tea" : recipeInHand(s, "soup") ? "soup" : null;
    if (remedy) return { say: temper(s) + "I'm ill, so I make " + (remedy === "tea" ? "herb tea" : "broth") + " first; it will do me good.",
      steps: [{ act: "cook", item: remedy }, { act: "eat", item: remedy }] };
  }
  if (Mood.has(s, "wellFed") || s.hunger >= 80) return null;
  if (!(Mood.moodOf(s) < 40 || s.hunger < 55)) return null;
  const portions = Object.keys(Items).filter(k => Items[k].eat).reduce((n, k) => n + (s.inv[k] || 0), 0);
  if (portions < 4) return null; // a surplus only: never his last meal, never the dog's share either
  const meal = fireReady && recipeInHand(s, "stew") ? "stew"
    : fireReady && vessel && water && recipeInHand(s, "soup") ? "soup"
    : recipeInHand(s, "trailmix") ? "trailmix" : null;
  if (!meal) return null;
  return { say: temper(s) + (Mood.moodOf(s) < 40 ? "My spirits are low and I have food to spare, so I cook a proper meal first."
    : "I'm getting hungry and I have food to spare, so I cook a proper meal first."),
    steps: [{ act: "cook", item: meal }, { act: "eat", item: meal }] };
}

