// Hunting by hand in new play (plan.md section 5): animals have health,
// a blow or an arrow wounds them, and a kill goes straight into the pack.
import { animalDef } from "../rules/animals.ts";
import { ANIMAL_HEALTH } from "../rules/combat.ts";
import { takeStock } from "../rules/entities.ts";
import { inHand, knifeBonus } from "../rules/tools.ts";
import { afterTake, animalGone, fleeFrom, isAnimal } from "./animals.ts";
import { startBoarWindup } from "./boar.ts";
import type { SimEvent } from "./events.ts";
import { addItem } from "./inventory.ts";
import { nextFloat } from "./rng.ts";
import { trainSkill } from "./skill-xp.ts";
import type { ActorState, EntityState, SimState } from "./state.ts";
import { entitiesOfKind } from "./spatial.ts";

export const huntable = (e: EntityState): boolean =>
  isAnimal(e) && !animalGone(e) && ANIMAL_HEALTH[e.species as string] !== undefined;

export function nearestGame(state: SimState, actor: ActorState, range: number): EntityState | undefined {
  let best: EntityState | undefined;
  let bestDist = range;
  for (const e of entitiesOfKind(state, "animal")) {
    if (!huntable(e)) continue;
    const d = Math.hypot(e.x - actor.x, e.y - actor.y);
    if (d <= bestDist) {
      best = e;
      bestDist = d;
    }
  }
  return best;
}

export function woundGame(
  state: SimState, actor: ActorState, prey: EntityState, damage: number, events: SimEvent[],
): void {
  const species = prey.species as string;
  const def = animalDef(species)!;
  const note = (text: string): void => { events.push({ type: "note", actor: actor.id, text }); };
  const health = (prey.hp ?? ANIMAL_HEALTH[species]!) - damage;
  trainSkill(state, actor, "hunting", 1, events);
  if (health > 0) {
    prey.hp = health;
    // A boar turns on him instead of running; one already charging holds its line.
    if (species === "boar") {
      if (prey.animalMode !== "windup" && prey.animalMode !== "charge") startBoarWindup(prey, actor);
    } else fleeFrom(prey, actor.x, actor.y);
    if (def.bite && Math.hypot(prey.x - actor.x, prey.y - actor.y) <= 1 && nextFloat(state) < def.bite.lose) {
      if (actor.illness < 3) actor.illness += 1;
      note("The snake bites you.");
    } else note(`You wound the ${species}.`);
    return;
  }
  delete prey.hp; // the next of the population is unhurt
  const knife = knifeBonus(inHand(actor));
  addItem(state, actor, "meat", (def.meat ?? 1) + knife, events);
  if (def.hide) addItem(state, actor, "hides", 1 + knife, events);
  if (def.shell) addItem(state, actor, "shell", 1, events);
  if (def.feathers) addItem(state, actor, "feathers", def.feathers, events);
  trainSkill(state, actor, "hunting", 3, events);
  note(`You bring down the ${species}.`);
  const stock = prey.stocks.hunt;
  if (stock) takeStock(stock, "hunt", state.step);
  afterTake(state, prey, actor, "hunt");
}
