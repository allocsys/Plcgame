// Traps: snares and fish traps set on a tile, checked later for a catch that may
// have been robbed in the meantime. Outcomes are seeded, never saved.
import { isInt, seeded } from "../core/util.js";
import { ANIMALS, animalAt, gameAt, shoalNear } from "../world/animals.js";
import { thinned } from "../world/depletion.js";
import { tile } from "../world/gen.js";

// ---- Traps ----
// A trap is set on a tile and left: s.traps = [{ x, y, kind, set, checked, uses }], at most MAX_TRAPS, one to a tile. `set` is when it was
// last set (checking resets it), `checked` when it was last checked, `uses` how many more checks it will stand, like a tool's uses: the
// last check still counts, then it breaks. A catch is rolled on check from the world seed, the tile and the set time alone, so the same
// trap checked at the same moment always gives the same result and no roll is drawn from the turn's rng. Each of the first TRAP_CAP ticks
// after setting has its own small chance (`rate`, lifted by cover, tracks or a shoal, thinned as the tile is hunted or fished out), so the
// chance grows with time left and stops growing after a day. A catch left in the trap is robbed: likelier the longer past a day it sits,
// certain after three. A catch (or a robbed one) takes a unit from the tile's stock, like a hunt or a catch by hand.
export const TRAPS = {
  snare: { name: "snare", icon: "snare", make: { wood: 2, leaves: 2 }, uses: 6, rate: 0.03, food: "meat", stock: "hunt", info: "set in forest or grass; catches meat while you are away" },
  fishtrap: { name: "fish trap", icon: "fishtrap", make: { wood: 3, leaves: 3 }, uses: 6, rate: 0.035, food: "fish", stock: "fish", info: "set beside water; catches fish while you are away" }
};

export const MAX_TRAPS = 4, TRAP_CAP = 24, ROBBED_FROM = 24, ROBBED_BY = 72;

export const trapAt = (s, x, y) => (s.traps || []).find(t => t.x === x && t.y === y) || null;

// What a trap holds at time `at`: { kind: "caught", catchAt } | { kind: "robbed", catchAt } | { kind: "empty" }, with the elapsed ticks.
// The catch is what lives on the tile: a snare on a bird's nest takes meat and feathers, a fish trap among the crabs takes a crab
// (out of the forage stock, as gathering them by hand does); anything else is the trap's usual food.
export function trapOutcome(s, world, trap, at = s.time) {
  const d = TRAPS[trap.kind], elapsed = Math.max(0, at - trap.set), prey = animalAt(world, trap.x, trap.y);
  const food = trap.kind === "fishtrap" && prey === "crab" ? "crab" : d.food, stock = food === "crab" ? "forage" : d.stock;
  const extra = trap.kind === "snare" && prey === "bird" ? { feathers: ANIMALS.bird.feathers } : null;
  const place = trap.kind === "snare" ? (tile(world, trap.x, trap.y) === "F" ? 1.25 : 1) * (gameAt(world, trap.x, trap.y) ? 1.4 : 1)
    : shoalNear(world, trap.x, trap.y) || prey === "crab" ? 1.4 : 1;
  const p = d.rate * place * (1 - 0.6 * thinned(s, stock, trap.x, trap.y));
  const base = ((isInt(s.wseed) ? s.wseed : 1) * 1000003 ^ trap.x * 73856093 ^ trap.y * 19349663 ^ trap.set * 83492791 ^ (trap.kind === "snare" ? 97 : 193)) >>> 0;
  let catchAt = null;
  for (let i = 1; i <= Math.min(elapsed, TRAP_CAP); i++) if (seeded((base + i * 40503) >>> 0)() < p) { catchAt = trap.set + i; break; }
  if (catchAt === null) return { kind: "empty", elapsed, food, stock, prey };
  const age = at - catchAt;
  if (age > ROBBED_FROM && seeded((base ^ 0x9e3779b9) >>> 0)() < Math.min(1, (age - ROBBED_FROM) / (ROBBED_BY - ROBBED_FROM))) return { kind: "robbed", catchAt, elapsed, food, stock, prey };
  return { kind: "caught", catchAt, elapsed, food, stock, prey, extra };
}
