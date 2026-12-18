// Feeding (plan.md 8c, P7e-3): strong feelings on real events feed the
// voice a little xp. Fear, grief, relief and joy count. Each feeding the
// same day pays half the one before, a calm host gives little, and after
// a handful in one day it pays nothing. Leaf: numbers and small
// formulas; the sim reads the events.
export type Emotion = "fear" | "grief" | "relief" | "joy";

export const FEED_FADE = 0.5; // each feeding in a day pays this share of the last
export const FEED_DAY_MAX = 6; // after this many in one day it pays nothing
export const CALM_MOOD = 70; // a host in better spirits than this is calm
export const CALM_SHARE = 0.4; // a calm host pays this share

// Base xp per feeling; grief and fear bite hardest.
export function feedBase(emotion: Emotion): number {
  switch (emotion) {
    case "grief": return 2.5;
    case "fear": return 2;
    case "relief": return 1.5;
    case "joy": return 1.5;
  }
}

// How much this feeding pays, given how many already paid today and
// the host's mood. Junk mood counts as calm; never negative.
export function feedXp(emotion: Emotion, fedToday: number, mood: number): number {
  if (!(fedToday < FEED_DAY_MAX)) return 0;
  const calm = !(mood <= CALM_MOOD);
  return feedBase(emotion) * Math.pow(FEED_FADE, Math.max(0, fedToday)) * (calm ? CALM_SHARE : 1);
}
