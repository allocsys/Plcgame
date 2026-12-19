// The debt rows (plan.md 8c, P7e-3b): once he knows the voice (Ally or
// Partner) he may ask it what to do; an answer is a favor that builds
// debt, and the voice can collect on it. Mirrors collectBlocked in
// sim/debt.ts (it never decides: the sim re-validates the command).
// Pure: state in, plain data out.
import {
  ASK_WINDOW_STEPS, COLLECT_COST, FAVOR_DEBT, SOUR_HOSTILE, collectRefusal, knowsVoice,
} from "../rules/debt.ts";
import type { Command } from "../sim/commands.ts";
import type { SimState } from "../sim/state.ts";
import { thingsNear } from "./near-things.ts";

export const DEBT_LIST_MAX = 3;
export const DEBT_RANGE = 14; // tiles from the host

export interface DebtOption {
  id: number;
  label: string; // the thing he would be sent to
  answer: Command; // a plain thought: a favor when he is asking
  collect: Command; // the same thought, called in: no roll
}

export interface DebtModel {
  visible: boolean; // he knows the voice, so he can ask and owe it
  debt: number; // 0..100, whole numbers
  cost: number; // debt one collection spends
  favor: number; // debt an answer to his ask builds
  asking: boolean; // he is asking the voice what to do right now
  askOpen: number; // game steps an ask stays open
  sour: number; // collections lately
  nearHostile: boolean; // one more collection turns him against the voice
  reason: string | null; // why no collection can be made now
  options: DebtOption[]; // empty while he sleeps
}

const HIDDEN: DebtModel = {
  visible: false, debt: 0, cost: COLLECT_COST, favor: FAVOR_DEBT, asking: false,
  askOpen: ASK_WINDOW_STEPS, sour: 0, nearHostile: false, reason: null, options: [],
};

export function debtModel(state: SimState): DebtModel {
  const host = state.actors[0];
  const parasite = state.parasite;
  if (!host || host.dead || parasite.adrift || !knowsVoice(host.mind.path)) return HIDDEN;
  const waiting = host.mind.discovery.open !== null;
  const reason = waiting ? "he is waiting for your answer" : collectRefusal({
    path: host.mind.path, debt: parasite.debt, asleep: host.asleep, kind: "go",
  });
  const options = host.asleep ? [] : thingsNear(state, DEBT_RANGE, DEBT_LIST_MAX).map((n): DebtOption => {
    const nudge: Command = { kind: "nudge", actor: host.id, nudge: "do", target: n.id };
    return { id: n.id, label: n.label, answer: nudge, collect: { kind: "collect", actor: host.id, nudge } };
  });
  return {
    visible: true,
    debt: Math.round(parasite.debt),
    cost: COLLECT_COST,
    favor: FAVOR_DEBT,
    asking: parasite.ask !== null,
    askOpen: ASK_WINDOW_STEPS,
    sour: parasite.sour,
    nearHostile: parasite.sour >= SOUR_HOSTILE - 1,
    reason,
    options,
  };
}
