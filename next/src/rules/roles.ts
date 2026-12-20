// Companion roles (FLOW-2): the work a person is best fitted for, read
// from skill levels, background and traits. Computed on demand and never
// stored, so saves are unchanged. Leaf module, pure: same input, same
// answer, no RNG. The bias numbers feed candidates() in sim/role-bias.ts.

export type Role = "fisher" | "hunter" | "forager" | "builder" | "cook" | "medic" | "tender" | "scout";
export const ROLES: readonly Role[] = [
  "fisher", "hunter", "forager", "builder", "cook", "medic", "tender", "scout",
];
export const ROLE_LABEL: Readonly<Record<Role, string>> = {
  fisher: "Fisher", hunter: "Hunter", forager: "Forager", builder: "Builder",
  cook: "Cook", medic: "Medic", tender: "Tender", scout: "Scout",
};

export interface RoleInput {
  levels: Readonly<Record<string, number>>; // skill name -> level
  background: string;
  traits: readonly string[];
  seed: number; // breaks ties between equals, stable per person
}

export function roleScores(input: RoleInput): Record<Role, number> {
  const lv = (skill: string): number => input.levels[skill] ?? 0;
  const bg = (name: string, n: number): number => (input.background === name ? n : 0);
  const trait = (name: string, n: number): number => (input.traits.includes(name) ? n : 0);
  return {
    fisher: lv("fishing") * 2 + bg("fisher", 3),
    hunter: lv("hunting") * 2 + lv("sneaking") + bg("hunter", 3) + trait("reckless", 1),
    forager: lv("foraging") * 2 + bg("survivalist", 2),
    builder: lv("building") + lv("crafting") + bg("office", 1),
    cook: lv("cooking") * 2,
    medic: lv("medicine") * 2 + bg("medic", 3),
    tender: lv("firemaking") * 2 + bg("survivalist", 1),
    scout: lv("sneaking") * 2 + trait("reckless", 1),
  };
}

// Best fit; equals are split by a stable per-person rotation of the list.
export function roleOf(input: RoleInput): Role {
  const scores = roleScores(input);
  const best = Math.max(...ROLES.map((r) => scores[r]));
  const n = ROLES.length;
  const start = ((input.seed % n) + n) % n;
  for (let k = 0; k < n; k++) {
    const role = ROLES[(start + k) % n] as Role;
    if (scores[role] === best) return role;
  }
  return "fisher";
}

// The role an act belongs to; acts not listed carry no bias.
export const ACT_ROLE: Readonly<Record<string, Role>> = {
  fish: "fisher",
  hunt: "hunter", settrap: "hunter", checktrap: "hunter",
  forage: "forager", gather: "forager",
  chop: "builder", make: "builder", repair: "builder",
  shelter: "builder", firepit: "builder", rack: "builder", storage: "builder",
  bench: "builder", garden: "builder", lookout: "builder", kiln: "builder", wellhouse: "builder", mill: "builder",
  hut: "builder", expand: "builder", insulate: "builder",
  cook: "cook", salt: "cook", cure: "cook",
  treat: "medic",
  fire: "tender", stoke: "tender", boil: "tender", dry: "tender", collect: "tender",
  plant: "tender", harvest: "tender",
  search: "scout",
};
// Raising a camp goal: only builders do it when stubborn or proud.
export const BUILD_ACTS: readonly string[] = [
  "shelter", "firepit", "rack", "storage", "bench", "garden", "lookout", "kiln", "wellhouse", "mill",
];

export const ROLE_IN = 10; // the role's own acts
export const ROLE_OUT = -6; // another role's acts
export const PROUD_OUT = -8; // stubborn or proud, outside their trade
export const LEND_BONUS = 4; // loyal or pragmatic, lending a hand
export const RECKLESS_BONUS = 6;
export const CAREFUL_NIGHT = -10;
export const CAREFUL_FAR = -6;
export const SPREAD_ACT = -10; // per other person already on this act

const has = (traits: readonly string[], ...names: string[]): boolean =>
  names.some((name) => traits.includes(name));
export const lendsHand = (traits: readonly string[]): boolean => has(traits, "loyal", "pragmatic");
export const isCareful = (traits: readonly string[]): boolean => has(traits, "cautious", "wary");
export const keepsToTrade = (traits: readonly string[]): boolean => has(traits, "stubborn", "proud");

// Score change for one act, from role and traits alone.
export function roleBias(role: Role, act: string, traits: readonly string[]): number {
  const owner = ACT_ROLE[act];
  if (!owner) return 0;
  let bias = owner === role ? ROLE_IN : ROLE_OUT;
  if (owner !== role && keepsToTrade(traits)) bias += PROUD_OUT;
  if (traits.includes("reckless") && (act === "hunt" || act === "search")) bias += RECKLESS_BONUS;
  return bias;
}
export const refusesBuild = (role: Role, act: string, traits: readonly string[]): boolean =>
  keepsToTrade(traits) && role !== "builder" && BUILD_ACTS.includes(act);

// One plain line on why a person leans the way they do.
const ROLE_WHY: Readonly<Record<Role, string>> = {
  fisher: "best at the water's edge, so fishing comes first",
  hunter: "best with a spear and a quiet step, so hunting comes first",
  forager: "best at finding food and stones, so foraging comes first",
  builder: "best with tools, so building and wood come first",
  cook: "best at the fire's food, so cooking and drying come first",
  medic: "best at mending the hurt, so treating comes first",
  tender: "best with fire and garden, so tending comes first",
  scout: "light on their feet, so searching new ground comes first",
};
const TRAIT_WHY: Readonly<Record<string, string>> = {
  loyal: "lends a hand more", pragmatic: "lends a hand more",
  stubborn: "sticks to their own trade", proud: "will not build outside their trade",
  reckless: "is drawn to hunting and searching",
  cautious: "avoids night and far-off work", wary: "avoids night and far-off work",
};
export function roleExplain(role: Role, traits: readonly string[]): string {
  const lines = [...new Set(traits.map((t) => TRAIT_WHY[t]).filter((s): s is string => !!s))];
  return `${ROLE_LABEL[role]}: ${ROLE_WHY[role]}.` + (lines.length ? ` Also ${lines.join(", ")}.` : "");
}
