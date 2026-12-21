// How long a host lasts when left alone, in game days (plan.md 17, 3b:
// the era length is tuned from this). The first host only, no thoughts.
// Usage: node --experimental-strip-types tools/host-lifespan.ts [seeds] [maxDays]
import { STEPS_PER_DAY } from "../src/rules/time-scale.ts";
import { startHeroAutonomy } from "../src/sim/party-decide.ts";
import { createState } from "../src/sim/state.ts";
import type { ActorState } from "../src/sim/state.ts";
import { step } from "../src/sim/step.ts";

const seeds = Number(process.argv[2] ?? 8);
const maxDays = Number(process.argv[3] ?? 60);
const lives: number[] = [];
let alive = 0;
for (let seed = 1; seed <= seeds; seed++) {
  const state = createState(seed);
  startHeroAutonomy(state);
  const hero = state.actors[0] as ActorState;
  while (!hero.dead && state.step < maxDays * STEPS_PER_DAY) step(state, []);
  const days = state.step / STEPS_PER_DAY;
  if (!hero.dead) alive += 1;
  lives.push(days);
  console.log(`seed ${seed}: ${hero.dead ? "died" : "alive"} at day ${days.toFixed(1)}`);
}
lives.sort((a, b) => a - b);
console.log(`median ${lives[Math.floor(lives.length / 2)]?.toFixed(1)} days, ${alive}/${seeds} alive at ${maxDays}`);
