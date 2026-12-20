// What the voice remembers (ECHOES-3): the echo bank of rules/echo-bank.ts
// in plain words for the Voice sheet. One row per domain with an echo, the
// strongest first, then what the voice's past hosts learned about food.
// Pure: state in, plain data out; it never changes state. The bank belongs
// to the voice, so this shows even while it is adrift.
import { ECHO_DOMAINS, echoLevel } from "../rules/echo-bank.ts";
import type { EchoDomain } from "../rules/echo-bank.ts";
import { SOURCES } from "../rules/food-sources.ts";
import type { SourceId } from "../rules/food-sources.ts";
import { memoryScore } from "../rules/forage-memory.ts";
import type { SimState } from "../sim/state.ts";
import { LABEL as FOOD_LABEL, SHOW_AT } from "./food-memory-model.ts";

const DOMAIN_LABEL: Record<EchoDomain, string> = {
  foraging: "Foraging",
  fishing: "Fishing",
  hunting: "Hunting",
  building: "Building",
  crafting: "Crafting",
  sneaking: "Sneaking",
};

const LEVEL_WORD: readonly string[] = [
  "", "a faint echo", "a steady echo", "a strong echo", "a deep echo", "a full echo",
];

export interface EchoRow {
  domain: EchoDomain;
  label: string;
  level: number; // 1..5
  text: string;
}

export interface EchoFoodRow {
  id: SourceId;
  label: string;
  good: boolean;
  text: string;
}

export interface EchoModel {
  hasEchoes: boolean; // something to show at all
  rows: EchoRow[]; // strongest first
  food: EchoFoodRow[]; // strongest memory first
}

export function echoModel(state: SimState): EchoModel {
  const bank = state.parasite.echo;
  const rows: EchoRow[] = [];
  for (const domain of ECHO_DOMAINS) {
    const level = echoLevel(bank.skills[domain]);
    if (level <= 0) continue;
    const label = DOMAIN_LABEL[domain];
    rows.push({ domain, label, level, text: `${label}: ${LEVEL_WORD[level] ?? LEVEL_WORD[LEVEL_WORD.length - 1]}` });
  }
  rows.sort((a, b) => b.level - a.level);
  const food: EchoFoodRow[] = SOURCES
    .map((id) => ({ id, score: memoryScore(bank.food, id, state.step) }))
    .filter((s) => Math.abs(s.score) >= SHOW_AT)
    .sort((a, b) => Math.abs(b.score) - Math.abs(a.score))
    .map((s) => ({
      id: s.id,
      label: FOOD_LABEL[s.id],
      good: s.score > 0,
      text: `${FOOD_LABEL[s.id]} ${s.score > 0 ? "fed the hosts before him" : "let the hosts before him down"}.`,
    }));
  return { hasEchoes: rows.length > 0 || food.length > 0, rows, food };
}
