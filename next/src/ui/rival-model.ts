// The rival answers (plan.md 8c, P7g-1): once the player knows another
// voice whispers, four answers (cooperate, outcompete, expel, absorb)
// and the on/off setting. Mirrors the checks in sim/rival.ts (it never
// decides: the sim re-validates the command). Pure: state in, plain data out.
import { canSpendFocus } from "../rules/focus.ts";
import {
  ABSORB_CORRUPTION, ABSORB_FOCUS, AGENDA_LINES, COOPERATE_FOCUS, EXPEL_FOCUS, FAIL_SUSPICION, OUTCOMPETE_EDGE,
  absorbChance, absorbXp, canAbsorb, expelChance,
} from "../rules/rival.ts";
import type { RivalAction, RivalStance } from "../rules/rival.ts";
import type { Command } from "../sim/commands.ts";
import type { SimState } from "../sim/state.ts";

const pct = (n: number): string => `${Math.round(n * 100)}%`;

export interface AnswerOption {
  action: string;
  label: string;
  info: string;
  active: boolean; // already the standing answer
  reason: string | null; // why it cannot be done now, null when it can
  command: Command;
}

export interface RivalModel {
  on: boolean; // the setting
  known: boolean; // the player has noticed another whisperer
  gone: boolean;
  level: number; // its level, 0 when it is not in play
  hold: number;
  stance: RivalStance;
  agenda: string | null; // what it wants, once the player knows it is there
  setting: { label: string; warn: string | null; command: Command };
  options: AnswerOption[]; // only while a known rival has a host
}

const rival = (action: RivalAction): Command => ({ kind: "rival", action });

export function rivalModel(state: SimState): RivalModel {
  const parasite = state.parasite;
  const r = parasite.rival;
  const setting = r.on
    ? { label: "Allow the other voice: on", warn: "Turning it off sends it away for good.", command: rival("off") }
    : { label: "Allow the other voice: off", warn: null, command: rival("on") };
  const base = { on: r.on, known: r.known, gone: r.gone, level: r.host === null ? 0 : r.level, hold: r.hold, stance: r.stance, setting, agenda: r.known && r.agenda !== null ? AGENDA_LINES[r.agenda] : null };
  if (!r.on || !r.known || r.host === null || r.gone) return { ...base, options: [] };
  const hero = state.actors[0];
  const hostless = !hero || hero.dead || parasite.adrift ? "the voice has no host" : null;
  const short = (cost: number): string | null => canSpendFocus(parasite.focus, cost) ? null : "not enough focus";
  const stance = (action: "cooperate" | "outcompete"): string | null =>
    hostless ?? (r.stance === action ? "that is already your answer" : null);
  const options: AnswerOption[] = [
    {
      action: "cooperate", label: "Cooperate", active: r.stance === "cooperate", reason: stance("cooperate"),
      info: `Let it be: it lends ${COOPERATE_FOCUS} focus an hour, and your thoughts always win a contest.`,
      command: rival("cooperate"),
    },
    {
      action: "outcompete", label: "Outcompete", active: r.stance === "outcompete", reason: stance("outcompete"),
      info: `Set against it: your thoughts fit ${pct(OUTCOMPETE_EDGE)} better in a contest.`,
      command: rival("outcompete"),
    },
    {
      action: "expel", label: "Expel", active: false, reason: hostless ?? short(EXPEL_FOCUS),
      info: `Drive it out: ${EXPEL_FOCUS} focus, about ${pct(expelChance(parasite.level, parasite.focus, r.level))}. A miss makes him wonder (suspicion +${FAIL_SUSPICION}).`,
      command: rival("expel"),
    },
    {
      action: "absorb", label: "Absorb", active: false,
      reason: hostless ?? (canAbsorb(parasite.level, r.level) ? short(ABSORB_FOCUS) : "the other voice is stronger than yours"),
      info: `Swallow it: ${ABSORB_FOCUS} focus, about ${pct(absorbChance(parasite.level, r.level))}. Gives ${absorbXp(r.level)} xp and ${ABSORB_CORRUPTION} taint. A miss makes it stronger and him wonder (suspicion +${FAIL_SUSPICION}).`,
      command: rival("absorb"),
    },
  ];
  return { ...base, options };
}
