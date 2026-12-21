// The Whisper brain (WHEEL-1): three lobes round the host's mind, Insight
// (skills), Gift (stats) and Hunch (ideas), each with the things the voice
// can plant and what planting it would really be: the chance he takes it,
// the strain it costs him and the suspicion it adds. Mirrors the maths in
// sim/revelation.ts (it never decides: the sim rolls and re-validates).
// Pure: state in, plain data out.
import { SKILLS, SKILL_MAX_LEVEL, skillLevelFromXp } from "../rules/actions.ts";
import { STAT_KEYS } from "../rules/bonds.ts";
import { effectsOf } from "../rules/branches.ts";
import { GATED, closeness, hunchFit, hunchSuspicion, plantable } from "../rules/hunch.ts";
import { householdHas } from "../sim/village-tools.ts";
import type { StrainBand } from "../rules/mind.ts";
import {
  STRAIN_REFUSE, acceptChance, nudgeCost, openness, stageOf, strainBand,
} from "../rules/mind.ts";
import {
  GIFT_COOLDOWN_STEPS, GIFT_SUSPICION, INSIGHT_SUSPICION, canGift, giftFit, giftReady,
  insightFit,
} from "../rules/revelations.ts";
import { STEPS_PER_DAY } from "../rules/time-scale.ts";
import { toneStrain } from "../rules/tone.ts";
import { revealFit, revealWant, wantChip } from "../rules/wants.ts";
import type { Command } from "../sim/commands.ts";
import type { SimState } from "../sim/state.ts";
import { voiceKnowing } from "../sim/lore.ts";
import { wantsOf } from "../sim/wants.ts";
import { hiddenName } from "./lore-view.ts";
import { SKILL_LABEL, STAT_LABEL } from "./wheel-model.ts";

export const NODE_MAX = 6;

export type LobeId = "insight" | "gift" | "hunch";

export interface BrainNode {
  id: string;
  label: string;
  chance: number; // 0..1, that he takes it as his own idea right now
  strain: number; // whole points of strain it costs him, paid either way
  suspicion: number; // what it adds when it lands
  line: string; // what it does
  want?: string; // the dream it feeds, when it does
  command: Command;
}

export interface BrainLobe {
  id: LobeId;
  name: string;
  sub: string;
  // Why nothing here can be whispered right now, null when it can.
  barred: string | null;
  nodes: BrainNode[];
}

export interface BrainModel {
  strain: number;
  band: StrainBand;
  lobes: BrainLobe[];
}

const DEAF = "His head is pounding. He hears nothing.";

function cap(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function daysLeft(lastGift: number | null, step: number): number {
  if (lastGift === null) return 0;
  return Math.max(0, Math.ceil((GIFT_COOLDOWN_STEPS - (step - lastGift)) / STEPS_PER_DAY));
}

export function brainModel(state: SimState): BrainModel {
  const hero = state.actors[0];
  if (!hero || hero.dead || state.parasite.adrift) return { strain: 0, band: "clear", lobes: [] };
  const mind = hero.mind;
  const open = openness(hero.stats, hero.traits);
  const stage = stageOf(mind.suspicion);
  const reveal = effectsOf(state.parasite.branches, state.parasite.level).reveal;
  const deaf = mind.strain >= STRAIN_REFUSE;
  const wants = wantsOf(hero);
  const feeds = (kind: "insight" | "hunch", key: string): string | undefined => {
    const dream = revealWant(wants, kind, key);
    return dream ? wantChip(dream) : undefined;
  };
  const chance = (fit: number): number => acceptChance(fit, open, mind.strain, stage);
  const cost = (kind: "insight" | "gift" | "hunch", fit: number, mult: number): number =>
    Math.round(nudgeCost(kind, fit, mind.strain) * mult);

  const insight: BrainNode[] = SKILLS
    .filter((skill) => skillLevelFromXp(hero.skillXp[skill]) < SKILL_MAX_LEVEL)
    .map((skill) => ({ skill, xp: hero.skillXp[skill] ?? 0 }))
    .sort((a, b) => b.xp - a.xp)
    .slice(0, NODE_MAX)
    .map(({ skill, xp }): BrainNode => {
      const fit = revealFit(wants, "insight", skill, insightFit(xp));
      return {
        id: `insight-${skill}`, label: SKILL_LABEL[skill], chance: chance(fit), want: feeds("insight", skill),
        strain: cost("insight", fit, reveal), suspicion: INSIGHT_SUSPICION,
        line: `Lifts ${SKILL_LABEL[skill]} to level ${skillLevelFromXp(xp) + 1} in one leap. He takes it as his own idea.`,
        command: { kind: "nudge", actor: hero.id, nudge: "insight", skill },
      };
    });

  const gift: BrainNode[] = STAT_KEYS
    .filter((stat) => canGift(hero.stats[stat]))
    .slice(0, NODE_MAX)
    .map((stat): BrainNode => {
      const have = hero.stats[stat];
      const fit = giftFit(have);
      return {
        id: `gift-${stat}`, label: STAT_LABEL[stat], chance: chance(fit),
        strain: cost("gift", fit, 1), suspicion: GIFT_SUSPICION,
        line: `Raises ${STAT_LABEL[stat]} from ${have} to ${have + 1} for good.`,
        command: { kind: "nudge", actor: hero.id, nudge: "gift", stat },
      };
    });

  const hunch: BrainNode[] = plantable(mind.known, state.parasite.era.index)
    .map((recipe) => ({ recipe, close: closeness(recipe, hero.stats, hero.skillXp, hero.inv) }))
    .sort((a, b) => b.close - a.close)
    .slice(0, NODE_MAX)
    .map(({ recipe, close }): BrainNode => {
      const fit = revealFit(wants, "hunch", recipe, hunchFit(close));
      // A recipe the voice has never seen made stays unnamed until the Hunch lands.
      const unnamed = voiceKnowing(state, recipe) === "unknown";
      const label = unnamed ? hiddenName(recipe) : cap(GATED[recipe]?.label ?? recipe);
      return {
        id: `hunch-${recipe}`, label, chance: chance(fit), want: feeds("hunch", recipe),
        strain: cost("hunch", fit, toneStrain(state.parasite.tone, "hunch") * reveal),
        suspicion: hunchSuspicion(householdHas(state, "press")),
        line: unnamed
          ? "Plants how to make something the voice cannot name yet, and shows it to the voice. The nearer he already was, the less it costs."
          : `Plants how to make a ${label.toLowerCase()}. The nearer he already was, the less it costs.`,
        command: { kind: "nudge", actor: hero.id, nudge: "hunch", recipe },
      };
    });

  const cooldown = daysLeft(mind.lastGift, state.step);
  const giftBar = !giftReady(mind.lastGift, state.step)
    ? `Too soon after the last Gift: ready in ${cooldown} ${cooldown === 1 ? "day" : "days"}.`
    : gift.length === 0 ? "Every stat is already at its top." : null;
  const lobes: BrainLobe[] = [
    {
      id: "insight", name: "Insight", sub: "skills", nodes: insight,
      barred: deaf ? DEAF : insight.length === 0 ? "He has nothing left to learn." : null,
    },
    { id: "gift", name: "Gift", sub: "stats", nodes: gift, barred: deaf ? DEAF : giftBar },
    {
      id: "hunch", name: "Hunch", sub: "ideas", nodes: hunch,
      barred: deaf ? DEAF : hunch.length === 0 ? "He has thought of every recipe." : null,
    },
  ];
  return { strain: Math.round(mind.strain), band: strainBand(mind.strain), lobes };
}
