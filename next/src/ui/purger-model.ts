// The purger answers (plan.md 8c, P7g-2): once the player has seen a
// companion watching for the voice's carriers, four answers (soften,
// scare, forget, infect). Mirrors the checks in sim/purger.ts (it never
// decides: the sim re-validates the command). Pure: state in, plain data out.
import { effectsOf } from "../rules/branches.ts";
import { canSpendFocus } from "../rules/focus.ts";
import { CARRIER_MIN_LEVEL, canSeed, infectChance } from "../rules/infection.ts";
import { openness } from "../rules/mind.ts";
import {
  EXPOSE_HEAT, FORGET_FAIL_SUSPICION, FORGET_FOCUS, HEAT_MAX, INFECT_FAIL_SUSPICION, INFECT_FOCUS,
  PURGE_HEAT, SCARE_FAIL_SUSPICION, SCARE_FOCUS, SOFTEN_FAIL_SUSPICION, SOFTEN_FOCUS, TEST_HEAT,
  forgetChance, hunterInfectChance, scareChance, softenChance, zeal,
} from "../rules/purger.ts";
import type { PurgerAction } from "../rules/purger.ts";
import type { Command } from "../sim/commands.ts";
import { infectedCount } from "../sim/infection.ts";
import type { SimState } from "../sim/state.ts";
import { companionsOf } from "../sim/state.ts";
import type { AnswerOption } from "./rival-model.ts";

const pct = (n: number): string => `${Math.round(n * 100)}%`;

export interface PurgerModel {
  known: boolean; // a hunter the player knows of, still among the living
  hunter: string | null;
  heat: number; // 0..1 of the way to a purge
  stage: string; // what he is doing about it
  silenced: boolean; // frightened quiet for now
  purged: number; // carriers torn out so far
  options: AnswerOption[];
}

const purger = (action: PurgerAction): Command => ({ kind: "purger", action });

export function stageOf(heat: number, marked: string | null, told: boolean): string {
  if (marked !== null) return told ? `He has warned the host about ${marked}.` : `${marked} failed his test.`;
  if (heat >= PURGE_HEAT) return "He is about to act.";
  if (heat >= EXPOSE_HEAT) return "He is sure someone carries it.";
  if (heat >= TEST_HEAT) return "He is testing the others.";
  return "He is watching.";
}

export function purgerModel(state: SimState): PurgerModel {
  const p = state.parasite;
  const hunter = p.purger.known && p.purger.hunter !== null
    ? companionsOf(state).find((a) => a.id === p.purger.hunter) ?? null : null;
  if (!hunter) return { known: false, hunter: null, heat: 0, stage: "", silenced: false, purged: p.purger.purged, options: [] };
  const marked = p.purger.marked === null ? null : companionsOf(state).find((a) => a.id === p.purger.marked)?.name ?? null;
  const silenced = p.purger.silencedUntil !== null && state.step < p.purger.silencedUntil;
  const hero = state.actors[0];
  const hostless = !hero || hero.dead || p.adrift ? "the voice has no host" : null;
  const short = (cost: number): string | null => canSpendFocus(p.focus, cost) ? null : "not enough focus";
  const z = zeal(hunter.stats.intuition, hunter.traits);
  const carriers = effectsOf(p.branches, p.level).carriers;
  const infect = hunterInfectChance(infectChance({
    open: openness(hunter.stats, hunter.traits), mood: hunter.mood, tired: 100 - hunter.needs.energy, level: p.level,
  }));
  const infectReason = p.level < CARRIER_MIN_LEVEL ? "the voice is too weak to seed anyone"
    : !canSeed(infectedCount(state), p.level, carriers) ? "the voice cannot hold another thread" : short(INFECT_FOCUS);
  const options: AnswerOption[] = [
    {
      action: "soften", label: "Soften him", active: false, reason: hostless ?? short(SOFTEN_FOCUS),
      info: `Talk him round: ${SOFTEN_FOCUS} focus, about ${pct(softenChance(p.level, hunter.rel.bond, z))}. He never hunts again. A miss: suspicion +${SOFTEN_FAIL_SUSPICION}.`,
      command: purger("soften"),
    },
    {
      action: "scare", label: "Scare him", active: silenced,
      reason: hostless ?? (silenced ? "he is already frightened quiet" : short(SCARE_FOCUS)),
      info: `Frighten him quiet for a day: ${SCARE_FOCUS} focus, about ${pct(scareChance(hunter.stats.will, z))}. He will remember it. A miss: suspicion +${SCARE_FAIL_SUSPICION}.`,
      command: purger("scare"),
    },
    {
      action: "forget", label: "Make him forget", active: false, reason: hostless ?? short(FORGET_FOCUS),
      info: `Wipe what he knows: ${FORGET_FOCUS} focus, about ${pct(forgetChance(p.level, hunter.stats.int))}. He may take it up again after a rest. A miss: suspicion +${FORGET_FAIL_SUSPICION}.`,
      command: purger("forget"),
    },
    {
      action: "infect", label: "Infect him", active: false, reason: hostless ?? infectReason,
      info: `Seed him with the thread: ${INFECT_FOCUS} focus, about ${pct(infect)}. He stops hunting, and carries it. A miss: suspicion +${INFECT_FAIL_SUSPICION}.`,
      command: purger("infect"),
    },
  ];
  return {
    known: true, hunter: hunter.name, heat: Math.min(1, Math.max(0, p.purger.heat / HEAT_MAX)),
    stage: stageOf(p.purger.heat, marked, p.purger.told), silenced, purged: p.purger.purged, options,
  };
}
