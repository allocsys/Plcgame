// Character creation sheet model (moved out of escape-model.ts,
// RESCUE-1): the sheet, points left and the live problem line.

import { defaultSheet, sheetPointsLeft, sheetProblem } from "../rules/character.ts";
import type { CharacterSheet } from "../rules/character.ts";

// Character creation sheet model: points and problem live.
export interface SheetModel {
  sheet: CharacterSheet;
  pointsLeft: number;
  problem: string | null;
}
export function sheetModel(sheet: CharacterSheet = defaultSheet()): SheetModel {
  return { sheet, pointsLeft: sheetPointsLeft(sheet), problem: sheetProblem(sheet) };
}
