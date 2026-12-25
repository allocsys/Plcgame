// The cooking pot (plan.md 18): three ingredients, the mix decides the dish.
export const POT_SIZE = 3;
export const POT_SECONDS = 20;

export const POT_INGREDIENTS: readonly string[] = [
  "meat", "fish", "crab", "eggs", "berries", "herbs", "flour", "salt", "dried",
];

export interface Dish {
  item: string;
  n: number;
  water: number; // drinks of carried water the dish takes
}

// Null when the mix makes nothing worth eating.
export function potDish(items: readonly string[]): Dish | null {
  if (items.length !== POT_SIZE || !items.every((i) => POT_INGREDIENTS.includes(i))) return null;
  const n = (...ids: string[]): number => items.filter((i) => ids.includes(i)).length;
  const dish = (item: string, water = 0): Dish => ({ item, n: 1, water });
  if (n("flour") >= 2) return dish("bread");
  if (n("meat") && n("berries")) return dish("stew");
  if (n("fish", "crab") && n("herbs")) return dish("soup", 1);
  if (n("herbs") >= 2 && !n("meat", "fish", "crab", "eggs")) return dish("tea", 1);
  if (n("berries") >= 2 && n("salt")) return dish("jam");
  if (n("dried") && n("berries")) return dish("trailmix");
  // Anything else edible just comes out cooked, one portion for each.
  const raw = n("meat", "fish", "crab", "eggs");
  return raw ? { item: "cooked", n: raw, water: 0 } : null;
}
