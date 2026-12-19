// Camp goal ladder (FLOW-1): what a settled camp raises next, in order,
// and when the endless wood and food fallbacks should stand down. Leaf
// module, pure data and functions: same inputs, same answer, no RNG.

// Comfortable stock per living head. At or above it the "keep the pile
// up" fallbacks drop to FALLBACK_FULL so a goal outranks them.
export const WOOD_TARGET = 6;
export const FOOD_TARGET = 3;
export const FALLBACK_FULL = 12;

export function fallbackScore(base: number, have: number, perHead: number, heads: number): number {
  return have >= perHead * Math.max(1, heads) ? FALLBACK_FULL : base;
}

export interface CampGoal {
  kind: string; // building kind, also the act that raises it
  needs: readonly string[]; // kinds that must already stand
  score: number; // band 40-52: above the fallbacks, below needs and the wood pile
  why: string; // reason shown while working on it
  done: string; // journal line once it stands
  dayOnly: boolean;
}

// Raft is not in BUILDINGS yet, so the ladder stops at the lookout.
export const CAMP_GOALS: readonly CampGoal[] = [
  { kind: "shelter", needs: [], score: 52, why: "no roof over the camp", done: "The camp has a roof now.", dayOnly: false },
  { kind: "firepit", needs: [], score: 50, why: "the camp fire wants a stone ring", done: "The camp has a stone firepit.", dayOnly: true },
  { kind: "rack", needs: ["firepit"], score: 48, why: "food keeps on a drying rack", done: "The camp has a drying rack.", dayOnly: true },
  { kind: "storage", needs: ["shelter"], score: 46, why: "a storage pit for the food", done: "The camp has a storage pit.", dayOnly: true },
  { kind: "bench", needs: ["shelter"], score: 47, why: "gear is made at a workbench", done: "The camp has a workbench.", dayOnly: true },
  { kind: "garden", needs: ["shelter"], score: 43, why: "a garden plot for berries", done: "The camp has a garden plot.", dayOnly: true },
  { kind: "lookout", needs: ["bench"], score: 41, why: "a lookout to see further", done: "The camp has a lookout.", dayOnly: true },
];

export const goalOf = (kind: string): CampGoal | undefined =>
  CAMP_GOALS.find((goal) => goal.kind === kind);
export const GOAL_KINDS: readonly string[] = CAMP_GOALS.map((goal) => goal.kind);

// The next goal to work on: the first one not standing whose
// prerequisites do. `stands` says whether a kind stands at the camp.
export function nextGoal(stands: (kind: string) => boolean): CampGoal | null {
  for (const goal of CAMP_GOALS) {
    if (stands(goal.kind)) continue;
    if (goal.needs.every(stands)) return goal;
  }
  return null;
}
