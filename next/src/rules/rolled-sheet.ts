// A new host from a name alone (plan.md section 9, first day): role, age
// and one trait are rolled from the seed. Pure data.
import { TRAIT_INFO, defaultSheet, sheetProblem, type CharacterSheet } from "./character.ts";
import { tradeOfSeed } from "./household.ts";
import { seeded } from "./weather.ts";

const YOUNGEST = 18;
const AGE_SPAN = 28;

export function rolledSheet(seed: number, name: string): CharacterSheet {
  const rng = seeded(((Number.isInteger(seed) ? seed : 1) ^ 0x1b873593) >>> 0);
  const sheet: CharacterSheet = {
    ...defaultSheet(),
    name: name.trim().slice(0, 30),
    age: YOUNGEST + Math.floor(rng() * AGE_SPAN),
    background: tradeOfSeed(seed),
  };
  const fitting = Object.keys(TRAIT_INFO).filter((t) => sheetProblem({ ...sheet, traits: [t] }) === null);
  const trait = fitting[Math.floor(rng() * fitting.length)];
  if (trait) sheet.traits = [trait];
  return sheet;
}
