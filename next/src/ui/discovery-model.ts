// Discovery sheet model (plan.md section 8): what the player sees
// when the host has noticed the voice. Pure read of sim state; the
// odds show as tags, not numbers. The HUD only renders this and
// sends the `discover` command back.
import { DISCOVERY_WAIT_STEPS, HOUR_STEPS } from "../rules/discovery.ts";
import type { Approach } from "../rules/discovery.ts";
import { assessAll } from "../sim/discovery.ts";
import type { SimState } from "../sim/state.ts";
import { heroOf } from "../sim/state.ts";

export type OddsTag = "likely" | "even" | "unlikely" | "long shot";

export function oddsTag(chance: number): OddsTag {
  return chance >= 0.7 ? "likely" : chance >= 0.5 ? "even" : chance >= 0.3 ? "unlikely" : "long shot";
}

export interface DiscoveryOption {
  approach: Approach;
  label: string;
  blurb: string;
  ok: boolean; // false: greyed, see reason
  reason: string | null;
  odds: OddsTag;
}

export interface DiscoveryModel {
  title: string;
  line: string;
  hoursLeft: number; // game hours before he shrugs it off
  options: DiscoveryOption[];
}

const LABEL: Readonly<Record<Approach, string>> = {
  seduce: "Offer him power", scare: "Frighten him", soften: "Befriend him", forget: "Make him forget",
};
const BLURB: Readonly<Record<Approach, string>> = {
  seduce: "A partner who will want more.",
  scare: "He obeys, but resentment builds.",
  soften: "An ally who consults you.",
  forget: "Back to unaware, with gaps.",
};

// Null unless he is waiting for an answer.
export function discoveryModel(state: SimState): DiscoveryModel | null {
  const hero = heroOf(state);
  if (!hero || hero.dead || state.escape.over) return null;
  const open = hero.mind.discovery.open;
  if (open === null) return null;
  const left = Math.max(0, DISCOVERY_WAIT_STEPS - (state.step - open));
  const hostile = hero.mind.path === "hostile";
  return {
    title: hostile ? "He still wants you gone" : "He has noticed you",
    line: "He stops and speaks to the voice. Stay silent and he shrugs it off.",
    hoursLeft: Math.ceil(left / HOUR_STEPS),
    options: assessAll(state, hero).map((a) => ({
      approach: a.approach, label: LABEL[a.approach], blurb: BLURB[a.approach],
      ok: a.ok, reason: a.reason, odds: oddsTag(a.chance),
    })),
  };
}
