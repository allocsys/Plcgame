// Old-engine parity snapshot (S6-T6 cutover): values captured from the
// old engine/ code at main c6e6d65, just before it was deleted, so the
// ported tables and sweeps stay pinned without importing dead code.
// Regenerating it needs the pre-cutover tree from git history.
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

export interface OldParity {
  terrain: Record<string, { name: string; walk: boolean; cost: number }>;
  worlds: { seed: number; rows: string[]; start: [number, number] }[];
  sizedWorlds: { seed: number; w: number; h: number; rows: string[]; start: [number, number] }[];
  seasons: Record<string, {
    temp: number; nightFrom: number; dusk: [number, number]; dawn: [number, number];
    forage: number; fish: number; hunt: number; eggs: number; odds: [string, number][];
  }>;
  seasonOfDay: string[];
  seasonDay: number[];
  daylightSweepHash: string;
  weatherOfDay: Record<string, string[]>;
  weatherAtHash: string;
  wxHash: string;
  weatherTable: Record<string, { chill: number; drain: number; wet: number; name: string }>;
  turnNotes: { clearRain: string | null; rainOvercast: string | null };
  animals: Record<string, {
    homes: string[]; spots: number; hunt?: number; meat?: number; hide?: boolean; sign: string;
  }>;
  animalSpawns: Record<string, { x: number; y: number; kind: string }[]>;
  stocks: Record<string, { cap: number; back: number }>;
  spentMsg: Record<string, string>;
  garments: Record<string, {
    slot: string; warm: number; rain: number; life: number; make?: Record<string, number>;
  }>;
  traps: Record<string, {
    make: Record<string, number>; uses: number; rate: number; food: string; stock: string;
  }>;
  maxTraps: number;
  predators: Record<string, number>;
  dog: Record<string, number>;
  dogFood: Record<string, { gain: number; trust: number }>;
}

export const OLD: OldParity = JSON.parse(
  readFileSync(new URL("./fixtures/old-parity.json", import.meta.url), "utf8"),
) as OldParity;

// Canonical sweep hash, matching how the fixture was captured.
export function sweepHash(value: unknown): string {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex");
}
