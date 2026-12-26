// Character creation at new game (moved out of escape-commands.ts,
// RESCUE-1). Called from apply-command.ts; refusals come back as
// plain reasons.

import { startFirstDay } from "./first-day.ts";
import { cleanSheet, sheetMaxHp, sheetProblem } from "../rules/character.ts";
import { BACKGROUNDS } from "../rules/companions.ts";
import type { SimEvent } from "./events.ts";
import type { SimState } from "./state.ts";
import { heroOf } from "./state.ts";
import { startVillage } from "./village-start.ts";

// Character creation: only before the tale starts (step 0, no
// companions yet), a valid sheet applied to the hero — name,
// age, background (with its starting XP), traits, stats and
// the max HP they imply.
export function applyCreateCharacter(state: SimState, sheetIn: unknown,
  events: SimEvent[], voice?: unknown): string | null {
  const hero = heroOf(state);
  if (!hero) return "No hero to create.";
  if (state.step > 0 || state.actors.length > 1) {
    return "The tale has already started.";
  }
  const sheet = cleanSheet(sheetIn, false);
  const problem = sheetProblem(sheet);
  if (problem) return problem;
  hero.name = sheet.name || hero.name;
  hero.age = sheet.age;
  hero.background = sheet.background;
  hero.traits = [...sheet.traits];
  hero.stats = { ...sheet.stats };
  hero.skillXp = { ...(BACKGROUNDS[sheet.background]?.xp ?? {}) };
  hero.needs.maxHp = sheetMaxHp(sheet);
  hero.needs.hp = hero.needs.maxHp;
  const name = typeof voice === "string" ? voice.trim().slice(0, 30) : "";
  if (name) state.daimonName = name;
  events.push({ type: "note", actor: hero.id,
    text: `${hero.name}, ${sheet.age}, ${sheet.background}, wakes in the village.` });
  startVillage(state, events);
  startFirstDay(state);
  return null;
}
