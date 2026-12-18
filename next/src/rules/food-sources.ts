// Food-source foresight (todo #23): when the berries and trees near
// camp are running low a far-sighted person does not wait for hunger;
// they pick a new source from what they know and are good at. Pure
// numbers: the trigger reads stocks that already exist (no memory of
// "last week"), the fit of each source reads skills, gear, traits and
// background.

// The camp's reach for berries and tree forage, in tiles.
export const FOOD_RADIUS = 12;
// Local forage counts as running low below this share of its
// capacity, or below FORAGE_PER_HEAD portions for each person.
export const LOW_FORAGE_SHARE = 0.3;
export const FORAGE_PER_HEAD = 3;
// With this many portions per head already carried nothing is pressing.
export const FOOD_COMFORT = 4;
// Base score of a source job; the fit and foresight nudge it.
export const SOURCE_SCORE = 60;
export const FIT_SCORE_CAP = 12;

export type SourceId = "farther" | "fish" | "hunt" | "trap" | "garden";
export const SOURCES: readonly SourceId[] = ["farther", "fish", "hunt", "trap", "garden"];

// What the fit of a source reads about the person.
export interface SourceMind {
  foraging: number;
  fishing: number;
  hunting: number;
  building: number;
  crafting: number;
  foresight: number;
  bow: boolean; // a bow in hand with arrows
  rod: boolean;
  cautious: boolean;
  reckless: boolean;
  background: string;
}

// How well a source suits this person: skill first, then gear, then
// temperament and trade. Farther bushes are the baseline anyone can
// do; the garden is the long view of the wise.
export function sourceFit(id: SourceId, m: SourceMind): number {
  switch (id) {
    case "farther":
      return 6 + m.foraging * 4 + (m.background === "survivalist" ? 2 : 0);
    case "fish":
      return m.fishing * 4 + (m.rod ? 4 : 0) + (m.background === "fisher" ? 2 : 0);
    case "hunt":
      return m.hunting * 4 + (m.bow ? 6 : 0) + (m.background === "hunter" ? 2 : 0) +
        (m.reckless ? 2 : 0) - (m.cautious ? 2 : 0);
    case "trap":
      return 2 + m.hunting * 2 + m.crafting + (m.cautious ? 4 : 0);
    case "garden":
      return m.foraging * 2 + m.building * 2 + (m.cautious ? 4 : 0) +
        Math.max(0, m.foresight - 4) * 4;
  }
}
