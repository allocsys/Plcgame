// The parasite itself (plan.md section 8a): the voice has a life apart
// from any one host. Strain, suspicion and residue belong to the host;
// level, xp, taint and the host count belong to us and live on
// state.parasite. Pure constants and pure formulas; sim/parasite.ts
// owns mutation. P7b-1 adds the state and xp only: nothing reads the
// level yet (perks are P7b-2, host death is P7b-3).
import { clamp } from "./bonds.ts";
import type { MindPath } from "./discovery.ts";

export const LEVEL_CAP = 10;

// Total xp needed to stand at level n (index n - 1). Small steps, no
// single spike; all of it tunable here.
export const XP_AT: readonly number[] = [0, 30, 100, 200, 320, 470, 650, 860, 1100, 1380];
export const XP_CAP: number = XP_AT[LEVEL_CAP - 1] ?? 0;

// Xp sources (plan.md 8a). A landed nudge earns up to XP_NUDGE_MAX,
// scaled by how well it fit him. Revelations pay more, a day survived
// with a host who is alive and well pays a steady amount.
export const XP_NUDGE_MAX = 2;
export const XP_HUNCH = 6;
export const XP_INSIGHT = 10;
export const XP_GIFT = 15;
export const XP_DAY = 8;
export const WELL_HP_SHARE = 0.5; // "well" means at least this share of his health

// Xp for a Discovery outcome he settles into. Ally most, Partner and
// Cowed less, Forget and Hostile none.
export const PATH_XP: Readonly<Record<MindPath, number>> = {
  none: 0, partner: 10, cowed: 10, ally: 20, hostile: 0,
};

// What the voice carries from host to host (plan.md 8a, "Taint").
export interface Taint {
  corruption: number; // from Partner, 0..100
  resentment: number; // from Cowed, 0..100
}

export interface ParasiteState {
  level: number; // 1..LEVEL_CAP, always the level its xp has reached
  xp: number; // 0..XP_CAP
  taint: Taint;
  hosts: number; // hosts carried this run, the first one counts
  adrift: { sinceStep: number } | null; // set while it has no host (P7b-3)
}

export function startParasite(): ParasiteState {
  return { level: 1, xp: 0, taint: { corruption: 0, resentment: 0 }, hosts: 1, adrift: null };
}

// The level a pile of xp has reached.
export function levelAt(xp: number): number {
  let level = 1;
  for (let n = 2; n <= LEVEL_CAP; n++) {
    if (xp >= (XP_AT[n - 1] ?? Infinity)) level = n;
  }
  return level;
}

// Xp still needed for the next level, 0 at the cap.
export function xpToNext(xp: number): number {
  const level = levelAt(xp);
  return level >= LEVEL_CAP ? 0 : (XP_AT[level] ?? 0) - xp;
}

// Xp for a nudge he took as his own. Fit is 0..1.
export function nudgeXp(fit: number): number {
  return XP_NUDGE_MAX * clamp(fit, 0, 1);
}

// Adds xp (never negative here) and keeps level in step. Returns how
// many levels it gained.
export function addXp(parasite: ParasiteState, amount: number): number {
  if (!(amount > 0)) return 0;
  const before = parasite.level;
  parasite.xp = clamp(parasite.xp + amount, 0, XP_CAP);
  parasite.level = levelAt(parasite.xp);
  return parasite.level - before;
}

function num(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

// Save backfill: older saves load at level 1, no taint, not adrift.
// Junk drops, and the level is rebuilt from the xp so the two never
// disagree.
export function cleanParasite(value: unknown): ParasiteState {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return startParasite();
  const raw = value as Record<string, unknown>;
  const xp = clamp(num(raw.xp, 0), 0, XP_CAP);
  const taint = typeof raw.taint === "object" && raw.taint !== null && !Array.isArray(raw.taint)
    ? raw.taint as Record<string, unknown> : {};
  const adrift = typeof raw.adrift === "object" && raw.adrift !== null && !Array.isArray(raw.adrift)
    ? raw.adrift as Record<string, unknown> : null;
  const since = adrift ? num(adrift.sinceStep, -1) : -1;
  return {
    level: levelAt(xp),
    xp,
    taint: {
      corruption: clamp(num(taint.corruption, 0), 0, 100),
      resentment: clamp(num(taint.resentment, 0), 0, 100),
    },
    hosts: Math.max(1, Math.floor(num(raw.hosts, 1))),
    adrift: since >= 0 ? { sinceStep: since } : null,
  };
}
