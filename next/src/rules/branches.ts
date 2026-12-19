// Branches (plan.md 8c, P7f-4). At levels 3, 6 and 9 the voice picks one
// path per tier. Picks are kept from host to host. A respec is only
// possible through a rebirth (host death or leap): each rebirth earns
// one change, and a first pick in an empty tier never uses it.
// A path picked in several tiers stacks. A leaf: numbers and shapes
// in, answers out; sim/branches.ts mutates.
import { clamp } from "./bonds.ts";

export const BRANCHES = ["whisperer", "puppeteer", "scholar", "chorus"] as const;
export type Branch = (typeof BRANCHES)[number];

export const BRANCH_LEVELS: readonly number[] = [3, 6, 9]; // the level that opens each tier

export interface BranchState {
  picks: (Branch | null)[]; // one slot per tier, null until picked
  respec: boolean; // a rebirth happened: one picked tier may change
}

export function startBranches(): BranchState {
  return { picks: BRANCH_LEVELS.map(() => null), respec: false };
}

export const isBranch = (value: unknown): value is Branch =>
  typeof value === "string" && (BRANCHES as readonly string[]).includes(value);

// Save backfill: junk drops to an empty slot, old saves start empty.
export function cleanBranches(value: unknown): BranchState {
  const raw = typeof value === "object" && value !== null && !Array.isArray(value)
    ? value as Record<string, unknown> : {};
  const list = Array.isArray(raw.picks) ? raw.picks : [];
  const picks = BRANCH_LEVELS.map((_, i): Branch | null => {
    const pick = list[i];
    return isBranch(pick) ? pick : null;
  });
  return { picks, respec: raw.respec === true && picks.some((p) => p !== null) };
}

// Tiers the level has opened, as indexes.
export const openTiers = (level: number): number[] =>
  BRANCH_LEVELS.flatMap((at, i) => (Math.floor(level) >= at ? [i] : []));

// Why a pick cannot be made, or null. `tier` is an index into BRANCH_LEVELS.
export function pickRefusal(state: BranchState, level: number, tier: unknown, branch: unknown): string | null {
  if (typeof tier !== "number" || !Number.isInteger(tier) || tier < 0 || tier >= BRANCH_LEVELS.length) {
    return "there is no such tier";
  }
  if (!isBranch(branch)) return "there is no such path";
  if (!openTiers(level).includes(tier)) return `that tier opens at level ${BRANCH_LEVELS[tier]}`;
  const current = state.picks[tier] ?? null;
  if (current === branch) return "the voice already walks that path";
  if (current !== null && !state.respec) return "a path is changed only after a rebirth";
  return null;
}

// Record a pick the caller has checked. Changing a pick uses the respec.
export function pick(state: BranchState, tier: number, branch: Branch): void {
  if ((state.picks[tier] ?? null) !== null) state.respec = false;
  state.picks[tier] = branch;
}

// A rebirth: if anything is picked, one tier may change.
export function rebirth(state: BranchState): void {
  if (state.picks.some((p) => p !== null)) state.respec = true;
}

// How many opened tiers walk this path (0..3).
export function steps(state: BranchState, level: number, branch: Branch): number {
  return openTiers(level).filter((i) => state.picks[i] === branch).length;
}

// ---- What each path gives, per tier picked ----
export const WHISPER_QUIET = 0.1; // x suspicion gained
export const WHISPER_TOLL = 0.08; // x strain per nudge
export const WHISPER_SIGN = 0.15; // x focus a sign costs
export const PUPPET_OVERSHADOW = 0.25; // x length of the hold
export const PUPPET_UPKEEP = 0.15; // x what each carrier adds to a nudge
export const SCHOLAR_REVEAL = 0.12; // x strain of a hunch or an insight
export const SCHOLAR_ECHO = 0.2; // x what an echo carries over
export const CHORUS_HIVE = 0.25; // x the share of strain evened out
export const CHORUS_POOL = 0.3; // x the acceptance a pooled nudge adds
export const BRANCH_FLOOR = 0.4; // no stack makes a cost lower than this

export interface Effects {
  quiet: number; // x suspicion gained
  toll: number; // x strain per nudge
  sign: number; // x focus per sign
  carriers: number; // extra carrier slots
  overshadow: number; // x hold length
  upkeep: number; // x carrier upkeep on a nudge
  reveal: number; // x strain of a revelation
  echo: number; // x echo share and cap
  hive: number; // x hive share
  pool: number; // x pooled acceptance bonus
}

const cut = (step: number, n: number): number => clamp(1 - step * n, BRANCH_FLOOR, 1);

export function effectsOf(state: BranchState, level: number): Effects {
  const w = steps(state, level, "whisperer");
  const p = steps(state, level, "puppeteer");
  const s = steps(state, level, "scholar");
  const c = steps(state, level, "chorus");
  return {
    quiet: cut(WHISPER_QUIET, w),
    toll: cut(WHISPER_TOLL, w),
    sign: cut(WHISPER_SIGN, w),
    carriers: Math.ceil(p / 2), // 1 tier +1, 3 tiers +2
    overshadow: 1 + PUPPET_OVERSHADOW * p,
    upkeep: cut(PUPPET_UPKEEP, p),
    reveal: cut(SCHOLAR_REVEAL, s),
    echo: 1 + SCHOLAR_ECHO * s,
    hive: 1 + CHORUS_HIVE * c,
    pool: 1 + CHORUS_POOL * c,
  };
}
