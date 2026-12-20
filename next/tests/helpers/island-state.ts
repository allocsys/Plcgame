// The old 24x24 island, kept for tests of island-only mechanics (wreck, spring,
// turtles, lake). The game itself starts in the village (plan.md 16).
import { normalizeSeed } from "../../src/sim/rng.ts";
import { siteSpawns } from "../../src/rules/sites.ts";
import { assembleState } from "../../src/sim/state.ts";
import { genWorld } from "./island-gen.ts";

export function createIslandState(seed: number, width = 24, height = 24) {
  const normalized = normalizeSeed(seed);
  const generated = genWorld(normalized, width, height);
  return assembleState(normalized, generated, (grid) => siteSpawns(grid, normalized, generated.start), false);
}
