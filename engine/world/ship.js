// Rescue by ship: signal fires on three days, the seeded ship schedule and the
// castaway's reading of it, and flashing a signal mirror on a clear ship day.
import Ch from "../character/character.js";
import { dayNum, isNight } from "../core/clock.js";
import { clamp, isInt, seeded } from "../core/util.js";
import { weatherOf } from "../core/weather.js";
import { lookoutHere } from "../items/buildings.js";

// ---- Actions the AI may pick from ----
// `ticks` is the time the step costs, `base` its base chance (null = always works). The engine checks the requirement first.
export const ESCAPE_SIGNALS = 3; // signal fires lit on three different days bring a rescue (the optional ending)

// Ships pass about one day in three (from the world seed, never on days 1-2). A signal only counts on such a day, and only in dry weather.
export const SHIP_ODDS = 0.35, SAIL_NOTE = "A sail shows far out on the horizon.";

export const shipDay = (seed, day) => day > 2 && seeded((isInt(seed) ? seed : 1) * 3571 + day * 92821 + 5)() < SHIP_ODDS;

export const shipToday = s => shipDay(s.wseed, dayNum(s.time));

// The passing-ship schedule, legible: the true next ship day is seeded (shipDay), and the castaway's
// reading of it is only as good as his intuition (a lookout platform sharpens it to exact). The
// estimate is rolled once from the seed and the day, so it holds still all day, like the forecast.
export const nextShipIn = (seed, day, within = 21) => { for (let d = 0; d <= within; d++) if (shipDay(seed, day + d)) return d; return null; };

export function shipHint(s) {
  const day = dayNum(s.time), truth = nextShipIn(s.wseed, day);
  if (truth === 0) return { today: true, inDays: 0, sure: true, text: "A sail is in sight today: a ship is passing." };
  const sharp = (s.char?.intuition ?? 3) >= 5 || lookoutHere(s), spread = sharp ? 0 : (s.char?.intuition ?? 3) >= 3 ? 1 : 2;
  const err = spread ? Math.floor(seeded((isInt(s.wseed) ? s.wseed : 1) * 7919 + day * 104729 + 3)() * (2 * spread + 1)) - spread : 0;
  const inDays = truth == null ? null : Math.max(1, truth + err);
  return { today: false, inDays, sure: sharp, truth,
    text: inDays == null ? "No sail is expected for a good while."
      : "A ship is expected in ~" + inDays + " day" + (inDays > 1 ? "s" : "") + (sharp ? " (read from the horizon signs)." : ", give or take " + spread + ".") };
}

// The signal mirror: sun flashed at a passing ship from high ground. Clear daytime only, one
// attempt a day, and a seen flash counts like a seen signal fire (the same signalDays). The odds
// are its own: weather first, a lookout and a craftsman's polish help; bounded well under certain.
const MIRROR_SKY = { heat: 0.6, clear: 0.55, calm: 0.5 };

export const mirrorSky = s => Object.hasOwn(MIRROR_SKY, weatherOf(s)) && !isNight(s.time);

export const mirrorOdds = s => mirrorSky(s)
  ? clamp(MIRROR_SKY[weatherOf(s)] + (lookoutHere(s) ? 0.15 : 0) + 0.02 * Ch.levelOf(s.xp?.crafting), 0.1, 0.85) : 0;
