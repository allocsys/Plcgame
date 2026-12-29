// Night predators and the dog in real time (S3-T4, plan.md 12.14):
// a hunter entity that stalks in from the dark, notices at 6 tiles
// (waking sleepers, interrupting work), chases at 2.4 tiles/s and
// gives up beyond 10 tiles or after 15 s; a lit fire keeps it 3
// tiles away, so fire/shelter/company is the way out, not running.
// How often it comes is the old per-tick risk (rules/predators.ts)
// rescaled per step; a mauling is injury only, never direct HP, so
// one night cannot kill a healthy castaway. The dog arrives from
// day 3, is tamed by feeding, follows or stays, hungers, warns and
// deters, and can be hurt, leave or die (old dog.js).
import { startWindup, wolfTurn } from "./combat.ts";
import { XP_FIGHT, perkRiskShare } from "../rules/levels.ts";
import { grantLevelXp } from "./levels.ts";
import { inHand } from "../rules/tools.ts";
import { FLEE_FIGHT_XP, skillLevelFromXp } from "../rules/actions.ts";
import { RAW } from "../rules/items.ts";
import {
  DOG, DOG_FOLLOW_DIST, DOG_FOLLOW_SPEED, DOG_WANDER_SPEED,
  PREDATOR_ATTACK_REACH, PREDATOR_CHASE_SPEED, PREDATOR_COOLDOWN_SECONDS,
  PREDATOR_FIRE_KEEPOUT, PREDATOR_GIVE_UP_DIST, PREDATOR_GIVE_UP_SECONDS,
  PREDATOR_NOTICE_RADIUS, dogHungerPerTick, predatorOdds, predatorRiskPerTick,
} from "../rules/predators.ts";
import { beastPassable } from "../rules/terrain.ts";
import { STEP_HZ, STEPS_PER_DAY, STEPS_PER_OLD_TICK, dayAtStep, perStep } from "../rules/time-scale.ts";
import { isNightAtStep, seasonAtStep, wxAtStep } from "../rules/weather.ts";
import { nearLitFire, tileCodeAt } from "./context.ts";
import { colonyNoise, defenceShare, gatesOf, perimeterShut, raiseAlarm, wallsOf, watchers } from "./colony-defence.ts";
import { colonyOn, colonists, hostOf } from "./colony-roster.ts";
import { coverFor, lookoutNear } from "./camp.ts";
import { dogEntity } from "./effects-gear.ts";
import { dogErrandStep } from "./dog-host.ts";
import type { SimEvent } from "./events.ts";
import { countOf } from "./inventory.ts";
import { nextFloat } from "./rng.ts";
import { trainSkill } from "./skill-xp.ts";
import { wakeForDanger } from "./sleep.ts";
import { householdHas } from "./village-tools.ts";
import type { ActorState, EntityState, SimState } from "./state.ts";
import { allocateId, makeEntity } from "./state.ts";
import { entitiesOfKind } from "./spatial.ts";
const note = (events: SimEvent[], actor: ActorState, text: string): void => {
  events.push({ type: "note", actor: actor.id, text });
};
function heroOf(state: SimState): ActorState | undefined {
  return state.actors.find((a) => !a.dead) ?? state.actors[0];
}
// With you and fit to help (old dogWith): the gate on every benefit.
export function dogWith(state: SimState, actor: ActorState): boolean {
  const dog = state.dog;
  const entity = dogEntity(state);
  if (!entity || dog.state !== "tamed" || dog.hp <= 0 || !dog.following) return false;
  if (dog.hunger < 15 || dog.injury >= 2) return false;
  return Math.hypot(entity.x - actor.x, entity.y - actor.y) <= 2.5;
}
function moveToward(
  state: SimState, entity: EntityState, tx: number, ty: number, speed: number,
  keepOutFires = false,
): void {
  const dx = tx - entity.x;
  const dy = ty - entity.y;
  const dist = Math.hypot(dx, dy);
  if (dist < 1e-6) return;
  entity.heading = Math.atan2(dy, dx);
  const stepLen = Math.min(dist, speed / STEP_HZ);
  const nx = entity.x + (dx / dist) * stepLen;
  const ny = entity.y + (dy / dist) * stepLen;
  const ok = (x: number, y: number): boolean =>
    beastPassable(state.world, Math.floor(x), Math.floor(y)) &&
    (!keepOutFires || !nearLitFire(state, x, y, PREDATOR_FIRE_KEEPOUT));
  if (ok(nx, ny)) { entity.x = nx; entity.y = ny; }
  else if (ok(nx, entity.y)) entity.x = nx;
  else if (ok(entity.x, ny)) entity.y = ny;
}
function spawnBeside(state: SimState, actor: ActorState, kind: string): EntityState | null {
  const rot = Math.abs(state.seed) % 4;
  for (let n = 0; n < 8; n++) {
    const [dx, dy] = ([[1, 0], [0, 1], [-1, 0], [0, -1], [1, 1], [-1, 1], [1, -1], [-1, -1]] as [number, number][])[(n + rot) % 8] as [number, number];
    const x = Math.floor(actor.x) + dx + 0.5;
    const y = Math.floor(actor.y) + dy + 0.5;
    if (!beastPassable(state.world, Math.floor(x), Math.floor(y))) continue;
    const entity = makeEntity(allocateId(state), kind, x, y, tileCodeAt(state, x, y) ?? "");
    state.entities.push(entity);
    return entity;
  }
  return null;
}
// ---- The dog ----
function updateDog(state: SimState, events: SimEvent[]): void {
  const hero = heroOf(state);
  if (!hero || hero.dead) return;
  const dog = state.dog;
  const day = dayAtStep(state.step);
  const drawn = nearLitFire(state, hero.x, hero.y) !== null ||
    RAW.some((k) => countOf(hero, k) > 0) || countOf(hero, "cooked") > 0;
  if (!dog.seen && dog.state === "wild" && day >= DOG.fromDay && (drawn || day >= DOG.byDay)) {
    const entity = spawnBeside(state, hero, "dog");
    if (!entity) return;
    dog.seen = true;
    note(events, hero,
      "A lean wild dog has come to the edge of your camp, drawn by " +
      (nearLitFire(state, hero.x, hero.y) ? "the firelight" : "the smell of food") +
      ". He watches you, hungry and wary. Feeding him might win him over (tap him).");
    return;
  }
  if (dog.state === "gone" && state.step - dog.goneAtStep >= DOG.returnAfterTicks * STEPS_PER_OLD_TICK && drawn) {
    const entity = spawnBeside(state, hero, "dog");
    if (!entity) return;
    dog.seen = true;
    dog.hunger = 45;
    dog.trust = Math.min(dog.trust, 45);
    dog.state = dog.trust > 0 ? "taming" : "wild";
    note(events, hero, `${dog.name} comes back to the edge of camp, thin and wary. Feeding him might win him over again.`);
    return;
  }
  const entity = dogEntity(state);
  if (!entity || dog.state === "gone" || dog.state === "dead") return;
  const dist = Math.hypot(entity.x - hero.x, entity.y - hero.y);
  const waiting = dog.state === "tamed" && !dog.following && dist > 3;
  const wx = wxAtStep(state.seed, state.step);
  const foul = ["storm", "thunder", "cold", "rain"].includes(wx.code);
  const drain = dogHungerPerTick({
    following: dog.following, heroAsleep: hero.asleep, foulWeather: foul,
    winterNight: seasonAtStep(state.step) === "winter" && isNightAtStep(state.step),
    covered: nearLitFire(state, entity.x, entity.y) !== null,
  });
  const floor = waiting || dog.state === "wild" ? 30 : 0; // scavenges while waiting/wild
  const before = dog.hunger;
  dog.hunger = Math.max(floor, Math.min(100, dog.hunger - perStep(drain)));
  if (dog.state !== "wild") {
    if (state.step > 0 && state.step % STEPS_PER_DAY === 0 && dog.hunger >= 30) {
      dog.trust = Math.min(100, dog.trust + 2);
    }
    if (dog.hunger < 20 && !waiting) {
      dog.trust = Math.max(0, dog.trust - perStep(dog.hunger <= 0 ? 0.6 : 0.3));
    }
    for (const [at, line] of [[30, `${dog.name} is hungry. He needs feeding.`],
      [15, `${dog.name} is very hungry and whining at your heels.`],
      [0, `${dog.name} is starving.`]] as [number, string][]) {
      if (before > at && dog.hunger <= at) note(events, hero, line);
    }
    if ((dog.state === "tamed" && dog.trust < DOG.leaveAt && !waiting) ||
        (dog.state === "taming" && dog.trust <= 0 && dog.hunger <= 0)) {
      dog.state = "gone";
      dog.following = false;
      dog.goneAtStep = state.step;
      state.entities = state.entities.filter((e) => e !== entity);
      note(events, hero, `${dog.name} slips away, too hungry and too little trusted to stay.`);
      return;
    }
  }
  // Wounds: a bad one bleeds, a mild one mends on a full belly.
  if (dog.injury >= 2 && state.step % (6 * STEPS_PER_OLD_TICK) === 0) dog.hp = Math.max(0, dog.hp - 1);
  else if (dog.injury === 1 && dog.hunger > 50 && state.step % STEPS_PER_OLD_TICK === 0 &&
      nextFloat(state) < 0.03) {
    dog.injury = 0;
    note(events, hero, `${dog.name}'s wound has healed over.`);
  }
  if (dog.hp <= 0) {
    dog.state = "dead";
    dog.following = false;
    state.entities = state.entities.filter((e) => e !== entity);
    note(events, hero, `${dog.name} dies of his wounds. You bury him by the camp.`);
    return;
  }
  // An errand from the voice (P7f-3) beats following and wandering.
  if (dogErrandStep(state, entity, events, (x, y, speed) => moveToward(state, entity, x, y, speed))) return;
  // Movement: follow at a trot, stay near the stay spot, wild keeps
  // a wary distance and wanders around where he appeared.
  if (dog.state === "tamed" && dog.following) {
    entity.homeX = entity.x;
    entity.homeY = entity.y;
    if (dist > DOG_FOLLOW_DIST) {
      moveToward(state, entity, hero.x, hero.y, dist > 5 ? DOG_FOLLOW_SPEED + 0.6 : DOG_FOLLOW_SPEED);
    }
    return;
  }
  entity.modeSteps -= 1;
  if (dog.state !== "tamed" && dist < 2) {
    moveToward(state, entity, entity.x + (entity.x - hero.x), entity.y + (entity.y - hero.y), DOG_WANDER_SPEED + 0.5);
    return;
  }
  if (entity.modeSteps <= 0) {
    entity.heading = nextFloat(state) * Math.PI * 2;
    entity.modeSteps = 100 + Math.floor(nextFloat(state) * 200);
  }
  const homeDist = Math.hypot(entity.x - entity.homeX, entity.y - entity.homeY);
  const tx = homeDist > 2.5 ? entity.homeX : entity.x + Math.cos(entity.heading);
  const ty = homeDist > 2.5 ? entity.homeY : entity.y + Math.sin(entity.heading);
  moveToward(state, entity, tx, ty, DOG_WANDER_SPEED);
}
// The dog is hurt in a fight he threw himself into (old dogHurt).
function dogHurt(state: SimState, hero: ActorState, p: number, events: SimEvent[]): void {
  const dog = state.dog;
  if (!dogWith(state, hero) || nextFloat(state) >= p) return;
  dog.injury = Math.min(3, dog.injury + 1);
  dog.hp = Math.max(0, dog.hp - 3);
  if (dog.hp <= 0) {
    dog.state = "dead";
    dog.following = false;
    state.entities = state.entities.filter((e) => e.kind !== "dog");
    note(events, hero, `${dog.name} is killed throwing himself at the predator. You bury him where he fell.`);
  } else {
    note(events, hero, `${dog.name} is hurt in the fight with the predator (injury ${dog.injury}). Herbs or medicine would help him.`);
  }
}
// ---- Predators ----
function riskFor(state: SimState, actor: ActorState): number {
  const cover = coverFor(state, actor);
  return perkRiskShare(actor.growth) * predatorRiskPerTick({
    sheltered: cover.sheltered,
    hut: cover.hut,
    lookout: lookoutNear(state, actor) !== null,
    day: dayAtStep(state.step),
    tile: tileCodeAt(state, actor.x, actor.y),
    nearFire: nearLitFire(state, actor.x, actor.y) !== null,
    torchLit: actor.torchUntilStep > state.step,
    rawFood: RAW.some((k) => countOf(actor, k) > 0),
    dogWith: dogWith(state, actor),
    company: state.actors.filter(
      (a) => !a.dead && Math.hypot(a.x - actor.x, a.y - actor.y) <= 2,
    ).length,
    weatherPred: wxAtStep(state.seed, state.step).pred,
  });
}
function resolveAttack(state: SimState, predator: EntityState, target: ActorState, events: SimEvent[]): void {
  const held = inHand(target);
  const odds = predatorOdds({
    fightingLevel: skillLevelFromXp(target.skillXp.fighting),
    sneakingLevel: skillLevelFromXp(target.skillXp.sneaking),
    injury: target.injury,
    spear: (held.spear ?? 0) > 0,
    bowWithArrows: (held.bow ?? 0) > 0 && countOf(target, "arrows") > 0,
    dogWith: dogWith(state, target),
  });
  const enc = odds.fight > odds.flee ? "fight" : "flee";
  const guard = colonyOn(state) ? watchers(state).find((a) => a.id !== target.id && Math.hypot(a.x - target.x, a.y - target.y) <= 6) : undefined;
  const won = nextFloat(state) < Math.min(0.95, odds[enc] + (guard ? 0.2 : 0)); // C-5 watcher drives it off
  if (enc === "fight") {
    if ((held.bow ?? 0) > 0 && countOf(target, "arrows") > 0) {
      target.inv.arrows = countOf(target, "arrows") - 1;
      if (!target.inv.arrows) delete target.inv.arrows;
      target.tools.bow = (target.tools.bow as number) - 1;
    } else if ((held.spear ?? 0) > 0) {
      target.tools.spear = (target.tools.spear as number) - 1;
      if (target.tools.spear === 0) note(events, target, "Your spear breaks.");
    }
  }
  target.skillXp[enc === "fight" ? "fighting" : "sneaking"] =
    (target.skillXp[enc === "fight" ? "fighting" : "sneaking"] ?? 0) + (won ? 6 : 3);
  if (enc === "flee") trainSkill(state, target, "fighting", FLEE_FIGHT_XP, events);
  if (won) {
    if (enc === "fight") grantLevelXp(state, target, XP_FIGHT, events);
    note(events, target, guard ? `${guard.name} drives the predator off with ${target.name}.`
      : enc === "fight" ? "You stand your ground and drive the predator off."
      : "You slip away from the predator through the dark.");
  } else {
    if (target.injury < 3) target.injury += 1; // injury, never direct HP
    note(events, target, enc === "fight"
      ? "You fight the predator off, but it hurts you first."
      : "You run from the predator, but it catches you and hurts you.");
  }
  dogHurt(state, target, won ? 0.15 : 0.45, events);
  predator.animalMode = "flee";
  predator.modeSteps = 5 * STEP_HZ;
  state.predators.cooldownUntilStep = state.step + PREDATOR_COOLDOWN_SECONDS * STEP_HZ;
}
// The spyglass (plan.md 20): the beast is seen while still far off, so
// sleepers are up and there is time to reach a fire.
function spotted(state: SimState, hero: ActorState, events: SimEvent[]): void {
  if (colonyOn(state)) raiseAlarm(state, events, "tracks circling the household");
  for (const actor of state.actors) {
    if (!actor.dead) wakeForDanger(state, actor.id, events);
  }
  note(events, hero, "Through the spyglass you see something moving far out in the dark. Make for a fire.");
}
function updatePredator(state: SimState, events: SimEvent[]): void {
  const hero = heroOf(state);
  const predator = entitiesOfKind(state, "predator")[0];
  if (!isNightAtStep(state.step)) {
    if (predator) state.entities = state.entities.filter((e) => e !== predator);
    return;
  }
  if (!hero || hero.dead) return;
  const day = dayAtStep(state.step);
  if (day < 3) return;
  const folks = colonyOn(state) ? colonists(state) : [hero]; // C-5 household target
  const anchor = colonyOn(state) ? folks.find((a) => a.id === colonyNoise(state).sources.find((src) => src.who)?.who?.id) ?? hostOf(state) ?? hero : hero;
  const householdRisk = (): number => colonyOn(state) ? Math.max(0, ...folks.map((a) => riskFor(state, a))) * defenceShare(state) : riskFor(state, hero);
  // First at-risk night: tracks and a howl only, nothing closes in.
  if (state.predators.signDay === 0 && !state.predators.met) {
    if (householdRisk() <= 0) return;
    state.predators.signDay = day;
    note(events, hero, (hero.asleep
      ? "You wake in the dark to fresh tracks circling close"
      : "In the dark you find fresh tracks circling close") +
      ", and something howls far off. Whatever hunts here, a fire would keep it away.");
    return;
  }
  if (state.predators.signDay === day && !state.predators.met) return;
  if (!predator) {
    if (state.step < state.predators.cooldownUntilStep) return;
    const p = householdRisk();
    if (p <= 0 || nextFloat(state) >= perStep(p)) return;
    // It comes from the dark at notice-plus distance, on passable
    // ground; the angle is the sim rng's, so replays match.
    const baseAngle = nextFloat(state) * Math.PI * 2;
    for (let n = 0; n < 16; n++) {
      const angle = baseAngle + (n * Math.PI) / 8;
      const x = anchor.x + Math.cos(angle) * (PREDATOR_NOTICE_RADIUS + 2.5);
      const y = anchor.y + Math.sin(angle) * (PREDATOR_NOTICE_RADIUS + 2.5);
      if (!beastPassable(state.world, Math.floor(x), Math.floor(y))) continue;
      if (perimeterShut(state)) { const line = [...wallsOf(state), ...gatesOf(state)]; // outside wall line
        const xs = line.map((e) => e.x), ys = line.map((e) => e.y);
        if (x >= Math.min(...xs) - 1 && x <= Math.max(...xs) + 1 && y >= Math.min(...ys) - 1 && y <= Math.max(...ys) + 1) continue; }
      const entity = makeEntity(allocateId(state), "predator", x, y, tileCodeAt(state, x, y) ?? "");
      entity.animalMode = "stalk";
      entity.modeSteps = 0;
      state.entities.push(entity);
      if (householdHas(state, "spyglass")) spotted(state, hero, events);
      return;
    }
    state.predators.cooldownUntilStep = state.step + 10 * STEP_HZ;
    return;
  }
  const intercept = colonyOn(state) ? watchers(state).find((a) => Math.hypot(a.x - predator.x, a.y - predator.y) <= 4) : undefined;
  const target = intercept ?? (colonyOn(state) ? folks : state.actors)
    .filter((a) => !a.dead)
    .sort((a, b) =>
      Math.hypot(a.x - predator.x, a.y - predator.y) - Math.hypot(b.x - predator.x, b.y - predator.y))[0] ?? hero;
  const dist = Math.hypot(target.x - predator.x, target.y - predator.y);
  if (predator.animalMode === "flee") {
    moveToward(state, predator,
      predator.x + (predator.x - target.x), predator.y + (predator.y - target.y), 3);
    predator.modeSteps -= 1;
    if (predator.modeSteps <= 0 || dist > PREDATOR_GIVE_UP_DIST + 2) {
      state.entities = state.entities.filter((e) => e !== predator);
    }
    return;
  }
  if (predator.animalMode === "windup" || predator.animalMode === "recover") {
    wolfTurn(state, predator, target, events);
    return;
  }
  if (predator.animalMode === "stalk") {
    if (dist <= PREDATOR_NOTICE_RADIUS) {
      predator.animalMode = "chase";
      predator.modeSteps = 0;
      state.predators.met = true;
      for (const actor of state.actors) {
        if (!actor.dead && Math.hypot(actor.x - predator.x, actor.y - predator.y) <= PREDATOR_NOTICE_RADIUS) {
          wakeForDanger(state, actor.id, events); // wakes + dangerInterrupt
        }
      }
      if (colonyOn(state)) raiseAlarm(state, events, "a predator is hunting the household");
      note(events, target, colonyOn(state) ? "Eyes shine in the dark, close. Something is hunting the household — get to a fire!" : "Eyes shine in the dark, close. Something is hunting you — get to a fire!");
    } else {
      moveToward(state, predator, target.x, target.y, 1.6, true);
      return;
    }
  }
  // Chase: faster than the hero, but fire holds it off and it gives
  // up beyond 10 tiles or after 15 s.
  predator.modeSteps += 1;
  if (dist > PREDATOR_GIVE_UP_DIST || predator.modeSteps > PREDATOR_GIVE_UP_SECONDS * STEP_HZ) {
    predator.animalMode = "flee";
    predator.modeSteps = 5 * STEP_HZ;
    state.predators.cooldownUntilStep = state.step + PREDATOR_COOLDOWN_SECONDS * STEP_HZ;
    note(events, target, "The predator gives up the chase and melts into the dark.");
    return;
  }
  if (dist <= PREDATOR_ATTACK_REACH) {
    if (state.newPlay && !colonyOn(state) && target === state.actors[0]) startWindup(predator);
    else resolveAttack(state, predator, target, events);
    return;
  }
  moveToward(state, predator, target.x, target.y, PREDATOR_CHASE_SPEED, true);
}
export function updatePredatorsAndDog(state: SimState, events: SimEvent[]): void {
  updateDog(state, events);
  updatePredator(state, events);
}
