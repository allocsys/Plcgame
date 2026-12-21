// The echo bank (ECHOES-1): what the voice itself has learned from the
// hosts it has ridden. While a host trains a skill, the voice banks a
// share of that xp in the same domain; the bank belongs to the voice, so
// it outlives every host. It grows steadily and slows near its cap, so a
// long line of hosts keeps improving without any one life mattering too
// much. ECHOES-2 turns the bank into hints for the next host (never free
// skills). The one-shot skill lift on a host change is rules/echoes.ts and
// is separate. Leaf: numbers and pure functions; sim/echo-bank.ts writes.

import { cleanMemory } from "./forage-memory.ts";
import type { ForageMemory } from "./forage-memory.ts";

export const ECHO_DOMAINS = [
  "foraging", "fishing", "hunting", "building", "crafting", "sneaking",
] as const;
export type EchoDomain = (typeof ECHO_DOMAINS)[number];

export const BANK_SHARE = 0.1; // share of a host's new skill xp that is banked
export const BANK_CAP = 150; // most xp a domain can hold
// Bank xp at which a domain reaches echo level 1, 2, 3...
export const ECHO_LEVEL_AT: readonly number[] = [10, 30, 60, 100, 140];
export const ECHO_MAX_LEVEL = ECHO_LEVEL_AT.length;

export interface EchoBank {
  skills: Partial<Record<EchoDomain, number>>; // banked xp per domain, 0..BANK_CAP
  seen: Partial<Record<EchoDomain, number>>; // the current host's skill xp when last counted
  host: number; // id of the host being counted, -1 for none yet
  since: number; // step the voice first counted this host, -1 for none yet (PACE-AGE)
  food: ForageMemory; // what each food source gave the voice's hosts (ECHOES-2)
  foodAt: number; // step the host's food memory was last folded in
}

export function startEchoBank(): EchoBank {
  return { skills: {}, seen: {}, host: -1, since: -1, food: {}, foodAt: 0 };
}

// Xp added to a bank of `bank` by a host's `delta` new skill xp. The share
// slows to nothing as the bank fills, and never overshoots the cap.
export function bankGain(bank: number, delta: number): number {
  if (!(delta > 0) || !(bank >= 0) || bank >= BANK_CAP) return 0;
  return Math.min(BANK_CAP - bank, delta * BANK_SHARE * (1 - bank / BANK_CAP));
}

// The echo level of a bank: 0 below the first step, ECHO_MAX_LEVEL at most.
export function echoLevel(bank: number | undefined): number {
  if (!bank || !Number.isFinite(bank) || bank <= 0) return 0;
  let level = 0;
  for (const at of ECHO_LEVEL_AT) {
    if (bank >= at) level += 1;
  }
  return level;
}

function cleanXp(value: unknown, cap: number): number | null {
  return typeof value === "number" && Number.isFinite(value) && value >= 0
    ? Math.min(cap, value) : null;
}

function cleanRecord(value: unknown, cap: number): Partial<Record<EchoDomain, number>> {
  const out: Partial<Record<EchoDomain, number>> = {};
  if (typeof value !== "object" || value === null || Array.isArray(value)) return out;
  const raw = value as Record<string, unknown>;
  for (const domain of ECHO_DOMAINS) {
    const xp = cleanXp(raw[domain], cap);
    if (xp !== null) out[domain] = xp;
  }
  return out;
}

// Old saves have no bank: they start empty. Junk drops, values are capped.
export function cleanEchoBank(value: unknown): EchoBank {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return startEchoBank();
  const raw = value as Record<string, unknown>;
  const host = typeof raw.host === "number" && Number.isFinite(raw.host) ? Math.floor(raw.host) : -1;
  return {
    skills: cleanRecord(raw.skills, BANK_CAP),
    seen: cleanRecord(raw.seen, Number.MAX_SAFE_INTEGER),
    host: Math.max(-1, host),
    since: typeof raw.since === "number" && Number.isFinite(raw.since) ? Math.max(-1, Math.floor(raw.since)) : -1,
    food: cleanMemory(raw.food),
    foodAt: typeof raw.foodAt === "number" && Number.isFinite(raw.foodAt) ? Math.max(0, raw.foodAt) : 0,
  };
}
