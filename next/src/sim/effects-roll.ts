// Success rolls and tool wear shared by gather effects (S6-T1
// tool bonuses in chance/plenty, old conditions.js).

import type { ActionDef, ChanceInputs } from "../rules/actions.ts";
import { CRIT, actionDef, plentyFactor, successChance } from "../rules/actions.ts";
import { SNEAK_CHANCE } from "../rules/animals.ts";
import { moodModifier } from "../rules/mood.ts";
import { takeStock, thinnedShare } from "../rules/entities.ts";
import { dayAtStep } from "../rules/time-scale.ts";
import { toolChanceBonus, toolPlentyBonus, useTool, inHand } from "../rules/tools.ts";
import {
  SEASONS, daylightAtStep, fortuneOfDay, isRaining, seasonAtStep,
  windfallAtStep, wxAtStep,
} from "../rules/weather.ts";
import { actorSkillLevel, nearLitFire, stockEntityFor } from "./context.ts";
import type { ActionEffect } from "./effects-shared.ts";
import { note } from "./effects-shared.ts";
import { countOf } from "./inventory.ts";
import { nextFloat } from "./rng.ts";
import { sneakLevelOf } from "./sneak.ts";
import type { ActionState, ActorState, SimState } from "./state.ts";

// The success roll, carrying the luck: the best slice of a success is
// a stroke of luck (+1 haul), as in the old perform(). One draw.
interface Roll {
  ok: boolean;
  bonus: number;
  plenty: number;
}

// Sky inputs shared by every roll (old chance()/plenty()).
export function skyInputs(state: SimState, actor: ActorState, actionId: string): ChanceInputs {
  const wx = wxAtStep(state.seed, state.step);
  const season = SEASONS[seasonAtStep(state.step)];
  const lit = nearLitFire(state, actor.x, actor.y) !== null || actor.torchUntilStep > state.step;
  const seasonMul =
    actionId === "forage" ? season.forage
    : actionId === "fish" ? season.fish
    : actionId === "hunt" ? season.hunt
    : 1;
  return {
    weatherWork: wx.work,
    sight: wx.sight,
    gloom: lit ? 0 : 1 - daylightAtStep(state.step),
    seasonMul,
    fortune: fortuneOfDay(state.seed, dayAtStep(state.step)),
    fireBonus: wx.fire,
    wetWood: isRaining(wx.code),
    windfall: actionId === "chop" && windfallAtStep(state.seed, state.step),
    moodOdds: moodModifier(actor.mood, actor.effects, state.step, "odds"),
  };
}

export function rollGather(
  state: SimState,
  actor: ActorState,
  action: ActionState,
  placeChance = 0,
  placePlenty = 0,
): Roll {
  const def = actionDef(action.actionId) as ActionDef;
  const entity = stockEntityFor(state, actor, action.actionId, action.targetId);
  const stock = entity?.stocks[action.actionId];
  const thinned = stock ? thinnedShare(stock, action.actionId, state.step) : 0;
  const inputs: ChanceInputs = {
    skillLevel: actorSkillLevel(actor, def.skill),
    thinned,
    warmth: actor.needs.warmth,
    ...skyInputs(state, actor, action.actionId),
  };
  const arrows = countOf(actor, "arrows");
  // A hunt also draws on how quietly the hunter moves (todo #6).
  const sneakBonus = action.actionId === "hunt" ? SNEAK_CHANCE * sneakLevelOf(actor) : 0;
  const chance = successChance(def, {
    ...inputs, placeBonus: placeChance + sneakBonus,
    toolBonus: toolChanceBonus(inHand(actor), action.actionId),
  });
  const u = nextFloat(state);
  const ok = u < chance;
  if (ok && entity && stock) takeStock(stock, action.actionId, state.step);
  return {
    ok,
    bonus: ok && u < chance * CRIT ? 1 : 0,
    plenty: plentyFactor({
      ...inputs, placeBonus: placePlenty,
      toolBonus: toolPlentyBonus(inHand(actor), action.actionId, arrows),
    }, action.actionId),
  };
}

export function rollPlain(state: SimState, actor: ActorState, action: ActionState): boolean {
  const def = actionDef(action.actionId) as ActionDef;
  const chance = successChance(def, {
    skillLevel: actorSkillLevel(actor, def.skill),
    warmth: actor.needs.warmth,
    ...skyInputs(state, actor, action.actionId),
  });
  return nextFloat(state) < chance;
}

// Spend tool uses for a job, win or lose (old useTool notes).
export function wearTools(
  actor: ActorState, kinds: string[], events: Parameters<ActionEffect>[3],
): void {
  for (const k of kinds) {
    if (!(k in inHand(actor))) continue;
    const text = useTool(actor.tools, k);
    if (text) note(events, actor, text);
  }
}

