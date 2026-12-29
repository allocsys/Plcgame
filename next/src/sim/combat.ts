// New play: the player fights the night hunter by hand (plan.md RW-3).
// Strike and dodge are commands; the wolf shows a wind-up before it bites.
// Companions keep the old fight-or-flee roll (sim/predators.ts).
import { hardness } from "./hardness.ts";
import { skillLevelFromXp } from "../rules/actions.ts";
import * as C from "../rules/combat.ts";
import { STRENGTH_FACTOR } from "../rules/daimon.ts";
import { XP_FIGHT } from "../rules/levels.ts";
import { PREDATOR_ATTACK_REACH, PREDATOR_COOLDOWN_SECONDS } from "../rules/predators.ts";
import { passable } from "../rules/terrain.ts";
import { STEP_HZ } from "../rules/time-scale.ts";
import { inHand } from "../rules/tools.ts";
import { interruptAction } from "./actions.ts";
import { updateAllies } from "./allies.ts";
import { updateBoars } from "./boar.ts";
import { nearestGame, woundGame } from "./game.ts";
import { removeItem } from "./inventory.ts";
import { boosted } from "./daimon-state.ts";
import { bowRangeOf } from "./ranged.ts";
import type { SimEvent } from "./events.ts";
import { grantLevelXp } from "./levels.ts";
import { clearMovement } from "./movement.ts";
import { wakeActor } from "./needs.ts";
import { nextFloat } from "./rng.ts";
import { trainSkill } from "./skill-xp.ts";
import type { ActorState, EntityState, SimState } from "./state.ts";
import { entitiesOfKind } from "./spatial.ts";

const note = (events: SimEvent[], actor: ActorState, text: string): void => {
  events.push({ type: "note", actor: actor.id, text });
};

const wolfOf = (state: SimState): EntityState | undefined =>
  entitiesOfKind(state, "predator")[0];

// The wolf comes first while it is fighting and in range; else the nearest game.
function foeOf(state: SimState, actor: ActorState, range: number): EntityState | undefined {
  const wolf = wolfOf(state);
  if (wolf && wolf.animalMode !== "flee" && Math.hypot(wolf.x - actor.x, wolf.y - actor.y) <= range) return wolf;
  return nearestGame(state, actor, range);
}

const fightOf = (actor: ActorState) => (actor.fight ??= {});

export const applyFight = (
  state: SimState, actor: ActorState, cmd: { kind: "attack" | "dodge"; heavy?: boolean }, events: SimEvent[],
): string | null =>
  cmd.kind === "attack" ? applyAttack(state, actor, !!cmd.heavy, events) : applyDodge(state, actor, events);

function applyAttack(state: SimState, actor: ActorState, heavy: boolean, events: SimEvent[]): string | null {
  if (!state.newPlay) return "there is no hand-to-hand fighting here";
  wakeActor(actor, events);
  const fight = fightOf(actor);
  // One press is held while the last strike is still going.
  if (fight.hitAt !== undefined || state.step < (fight.readyAt ?? 0)) fight.queued = heavy ? "heavy" : "light";
  else swing(state, actor, heavy, events);
  return null;
}

function swing(state: SimState, actor: ActorState, heavy: boolean, events: SimEvent[]): void {
  const fight = fightOf(actor);
  interruptAction(actor, "danger", events);
  if (actor.order && actor.order.kind !== "steer") {
    actor.order = null;
    clearMovement(actor);
  }
  const bow = bowRangeOf(actor);
  const reach = C.STRIKE_REACH + 1;
  const wolf = wolfOf(state);
  const threat = wolf && Math.hypot(wolf.x - actor.x, wolf.y - actor.y) <= Math.max(reach, bow) ? wolf : undefined;
  const foe = threat ?? foeOf(state, actor, reach) ?? foeOf(state, actor, bow);
  const distance = foe ? Math.hypot(foe.x - actor.x, foe.y - actor.y) : Infinity;
  // Out of arm's reach with a bow and an arrow, the press is a shot.
  const shot = distance > C.STRIKE_REACH && distance <= bow;
  if (foe && (shot || distance <= C.STRIKE_REACH + 1)) {
    actor.facing = Math.atan2(foe.y - actor.y, foe.x - actor.x);
  }
  delete fight.queued;
  fight.heavy = heavy;
  if (shot) fight.aim = { x: actor.x, y: actor.y };
  else delete fight.aim;
  fight.hitAt = state.step + (shot ? C.BOW_DRAW : C.STRIKE_WINDUP);
  fight.readyAt = state.step + (shot ? C.BOW_GAP : heavy ? C.HEAVY_GAP : C.STRIKE_GAP);
}

function applyDodge(state: SimState, actor: ActorState, events: SimEvent[]): string | null {
  if (!state.newPlay) return "there is no hand-to-hand fighting here";
  wakeActor(actor, events);
  const fight = fightOf(actor);
  if (state.step < (fight.dodgeAt ?? 0)) return null;
  if (actor.needs.energy < C.DODGE_ENERGY) return "too tired to dodge";
  const wolf = wolfOf(state);
  let dx = -Math.cos(actor.facing);
  let dy = -Math.sin(actor.facing);
  if (actor.order?.kind === "steer") ({ dx, dy } = actor.order);
  else if (wolf) {
    const length = Math.hypot(actor.x - wolf.x, actor.y - wolf.y) || 1;
    dx = (actor.x - wolf.x) / length;
    dy = (actor.y - wolf.y) / length;
  }
  interruptAction(actor, "danger", events);
  if (actor.order && actor.order.kind !== "steer") {
    actor.order = null;
    clearMovement(actor);
  }
  actor.needs.energy -= C.DODGE_ENERGY;
  fight.dx = dx;
  fight.dy = dy;
  fight.safeUntil = state.step + C.DODGE_SAFE;
  fight.dodgeAt = state.step + C.DODGE_GAP;
  return null;
}

// Each step: the dodge carries him, and a wound-up strike lands.
export function updateCombat(state: SimState, events: SimEvent[]): void {
  updateBoars(state, events);
  updateAllies(state, events);
  for (const actor of state.actors) {
    const fight = actor.fight;
    if (!fight || actor.dead) continue;
    if (state.step < (fight.safeUntil ?? 0)) dash(state, actor, fight.dx ?? 0, fight.dy ?? 0);
    if (fight.hitAt !== undefined && state.step >= fight.hitAt) {
      delete fight.hitAt;
      land(state, actor, events);
    }
    if (fight.queued && fight.hitAt === undefined && state.step >= (fight.readyAt ?? 0)) {
      swing(state, actor, fight.queued === "heavy", events);
    }
  }
}

function dash(state: SimState, actor: ActorState, dx: number, dy: number): void {
  const distance = C.DODGE_DISTANCE / C.DODGE_SAFE;
  const x = actor.x + dx * distance;
  if (passable(state.world, Math.floor(x), Math.floor(actor.y))) actor.x = x;
  const y = actor.y + dy * distance;
  if (passable(state.world, Math.floor(actor.x), Math.floor(y))) actor.y = y;
}

function land(state: SimState, actor: ActorState, events: SimEvent[]): void {
  const aim = actor.fight?.aim;
  delete actor.fight?.aim;
  const wolfOrGame = foeOf(state, actor, aim ? bowRangeOf(actor) : C.STRIKE_REACH + C.GAME_LUNGE);
  // Only game gets the lunge: the wolf has to be within arm's reach.
  const foe = !aim && wolfOrGame?.kind === "predator" &&
    Math.hypot(wolfOrGame.x - actor.x, wolfOrGame.y - actor.y) > C.STRIKE_REACH ? undefined : wolfOrGame;
  if (aim) {
    if (bowRangeOf(actor) === 0) return; // bow or arrows gone since the draw
    removeItem(actor, "arrows", 1, events, false);
    if (Math.hypot(actor.x - aim.x, actor.y - aim.y) > C.BOW_AIM_SLACK) {
      wear(actor, "bow", events);
      note(events, actor, "You moved, and the arrow goes wide.");
      return;
    }
  }
  if (!foe) return;
  const held = inHand(actor);
  const weapon = aim ? "bow" : (held.spear ?? 0) > 0 ? "spear" : (held.knife ?? 0) > 0 ? "knife" : null;
  const skill = 1 + C.FIGHT_SKILL_SHARE * skillLevelFromXp(actor.skillXp.fighting);
  const heavy = !aim && !!actor.fight?.heavy;
  const power = skill * (heavy ? C.HEAVY_DAMAGE_FACTOR : 1) * (boosted(state, actor, "strength") ? STRENGTH_FACTOR : 1);
  const damage = C.STRIKE_DAMAGE[weapon ?? "fists"] * power;
  if (weapon) wear(actor, weapon, events);
  if (foe.kind !== "predator") return woundGame(state, actor, foe, damage, events);
  const wolf = foe;
  const health = (wolf.hp ?? C.WOLF_HEALTH) - damage;
  wolf.hp = health;
  trainSkill(state, actor, "fighting", 1, events);
  if (health > 0) {
    // A heavy blow staggers it: a wound-up bite is lost.
    if (heavy) {
      wolf.animalMode = "recover";
      wolf.modeSteps = C.WOLF_RECOVER;
    }
    note(events, actor, heavy ? "Your heavy blow staggers it." : aim ? "Your arrow strikes home." : "Your blow lands.");
    return;
  }
  state.entities = state.entities.filter((e) => e !== wolf);
  state.predators.cooldownUntilStep = state.step + PREDATOR_COOLDOWN_SECONDS * STEP_HZ;
  grantLevelXp(state, actor, XP_FIGHT, events);
  trainSkill(state, actor, "fighting", 5, events);
  note(events, actor, "The wolf goes down and does not get up.");
}

function wear(actor: ActorState, weapon: "spear" | "knife" | "bow", events: SimEvent[]): void {
  actor.tools[weapon] = (actor.tools[weapon] as number) - 1;
  if (actor.tools[weapon] === 0) note(events, actor, `Your ${weapon} breaks.`);
}

export function startWindup(wolf: EntityState): void {
  wolf.animalMode = "windup";
  wolf.modeSteps = C.WOLF_WINDUP;
}

// The wolf stands to bite, then draws back before it closes again.
export function wolfTurn(state: SimState, wolf: EntityState, target: ActorState, events: SimEvent[]): void {
  wolf.modeSteps -= 1;
  if (wolf.modeSteps > 0) return;
  if (wolf.animalMode === "recover") {
    wolf.animalMode = "chase";
    wolf.modeSteps = 0;
    return;
  }
  wolf.animalMode = "recover";
  wolf.modeSteps = C.WOLF_RECOVER;
  const reach = PREDATOR_ATTACK_REACH + C.WOLF_LUNGE;
  if (state.step < (target.fight?.safeUntil ?? 0) ||
      Math.hypot(target.x - wolf.x, target.y - wolf.y) > reach) return;
  target.needs.hp = Math.max(0, target.needs.hp - C.WOLF_DAMAGE * hardness(state, target));
  if (target.needs.hp <= 0) target.deathCause = "wolf";
  wakeActor(target, events);
  interruptAction(target, "danger", events);
  if (nextFloat(state) < C.WOLF_INJURY_CHANCE && target.injury < 3) target.injury += 1;
  note(events, target, "The wolf's jaws catch you.");
}
