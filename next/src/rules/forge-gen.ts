// The forge village up the river (plan.md 18): where the smith lives. A
// smaller village drawn by genVillage from its own seed, with fewer homes
// and one plot given to the forge. Pure and deterministic. Not wired yet.

import { genVillage, VILLAGE_MIN } from "./village-gen.ts";
import type { GeneratedVillage, Rect, VillageLayout } from "./village-gen.ts";

export const FORGE_HOMES = 3;
const FORGE_SEED_SALT = 0x5a17f0e5;

export type ForgeLayout = VillageLayout & { forge: Rect };
export type GeneratedForgeVillage = GeneratedVillage & { layout: ForgeLayout };

// A house and the one-tile yard around it.
const inYard = (o: Rect, x: number, y: number): boolean =>
  x >= o.x - 1 && x <= o.x + o.w && y >= o.y - 1 && y <= o.y + o.h;

export function genForgeVillage(worldSeed: number): GeneratedForgeVillage {
  const base = genVillage((worldSeed ^ FORGE_SEED_SALT) >>> 0, VILLAGE_MIN, VILLAGE_MIN);
  const all = base.layout.houses;
  const houses = all.slice(0, FORGE_HOMES);
  // genVillage always places at least five houses.
  const forge = all[FORGE_HOMES] as Rect;
  const used = [...houses, forge];
  const dropped = all.slice(FORGE_HOMES + 1);
  // Empty plots go back to grass, never a kept yard or the well yard.
  const rows = base.rows.map((row, y) => [...row].map((code, x) =>
    code === "S" && dropped.some((o) => inYard(o, x, y)) && !used.some((o) => inYard(o, x, y)) &&
      Math.hypot(x - base.layout.well.x, y - base.layout.well.y) > 2.5 &&
      !(x === base.layout.dock.x && y === base.layout.dock.y)
      ? "G" : code).join(""));
  return { ...base, rows, layout: { ...base.layout, houses, forge } };
}
