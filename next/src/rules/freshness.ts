// The three food stages the bag shows (plan.md section 18).
import { isSpoiledAge, itemDef } from "./items.ts";
import { ticksToSteps } from "./time-scale.ts";

export function freshness(item: string, ageSteps: number): "fresh" | "stale" | "spoiled" {
  if (isSpoiledAge(item, ageSteps)) return "spoiled";
  const life = itemDef(item)?.life;
  const limit = life?.risky ?? life?.gone;
  return limit !== undefined && ageSteps >= ticksToSteps(limit) / 2 ? "stale" : "fresh";
}
