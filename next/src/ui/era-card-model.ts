// The era card (plan.md 17, section 6; ERA-4): shown when an era opens and
// kept in the Log. Pure: state in, plain data out; null in the first era.
import { ERA_LINES, ERA_NAMES, yearLabel } from "../rules/era.ts";
import type { SimState } from "../sim/state.ts";

export interface EraCardModel {
  title: string; // "Late Roman"
  year: string; // "AD 100"
  lines: string[];
}

const KEPT: Readonly<Record<string, string>> = {
  kiln: "a kiln", mill: "a mill", wellhouse: "a well-house",
};

export function eraCardModel(state: SimState): EraCardModel | null {
  const { index, year } = state.parasite.era;
  if (index === 0) return null;
  const lines = [...(ERA_LINES[index] ?? [])];
  const kept = Object.keys(KEPT)
    .filter((kind) => state.entities.some((e) => e.kind === kind))
    .map((kind) => KEPT[kind] as string);
  if (kept.length > 0) lines.push(`The village still has ${kept.join(", ")}.`);
  return { title: ERA_NAMES[index] ?? "A new age", year: yearLabel(year), lines };
}
