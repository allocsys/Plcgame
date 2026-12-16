// Planner due checks, camp and body (plan.md R4.3): camp before dark, dressing, cooling,
// drying off, health, fire and predators. Each returns a step to do first, or null.
import { temper, foresight } from "./needs.js";

// A camp before dark. A character who knows how (`q.builder`) puts up a shelter, lays a bed in it and lights a fire when night is coming and
// he has none nearby, once a day, before carrying on with hard work. Returns { say, steps } or null. The steps are plain acts: whatever each needs
// first (wood, leaves) is fetched by the act itself, and tiredness or hunger only make them slower and rougher, they do not stop it.
const CAMP_SKIP = ["shelter", "bed", "sleep", "fire", "stoke", "eat", "cook", "drink", "boil", "fill", "treat", "wait", "goto"];
export function campDue(s, act, goal, q) {
  if (!q.acts[act]?.labour || CAMP_SKIP.includes(goal) || !q.builder(s) || s.campTry === q.dayNum(s.time) || q.home(s)) return null;
  if (q.isNight(s.time) || !q.isNight(s.time + foresight(s))) return null; // only as dusk draws in
  if (s.inv.wood < q.WOOD.shelter && !q.hasNear(s, "forest")) return null;
  const steps = [{ act: "shelter" }];
  if (q.knows(s, "bed") && (s.inv.leaves >= q.BED.leaves || q.hasNear(s, "forage"))) steps.push({ act: "bed" });
  steps.push({ act: "fire" });
  return { say: temper(s) + "Night is coming, so I put up a camp before it is dark.", steps };
}

// Dressing for cold and wet. What he owns goes on when it beats what he wears; in foul weather or once chilled he also makes a garment,
// once a day, if the materials are in the pack or (leaves) near. Returns { say, steps, made } or null.
const FOUL = ["drizzle", "rain", "storm", "thunder", "cold", "fog"], CHILLED = 40, DRESS_SKIP = ["make", "wear", "strip", "sleep"];
export const DRESS_ACTS = ["wear", "make", "strip"], URGENT = ["drink", "boil", "fill", "eat", "cook", "fire", "shelter"];
export function dressDue(s, act, goal, q) {
  if (!q.acts[act]?.labour || DRESS_SKIP.includes(goal)) return null;
  const chilled = s.warmth < CHILLED, foul = (FOUL.includes(q.weather(s)) || q.season?.(s) === "winter") && !q.sheltered(s); // winter itself is foul enough to dress for
  if (!chilled && !foul && !q.isNight(s.time) && !q.isNight(s.time + foresight(s))) return null;
  const G = q.GARMENTS, worth = k => G[k] ? (G[k].warm + G[k].rain) * (q.wearFactor?.(s, k) ?? 1) : 0, gain = k => worth(k) - worth(s.worn?.[G[k].slot]); // worn-thin clothes are worth half
  const best = list => list.filter(k => gain(k) > 1e-9).sort((a, b) => gain(b) - gain(a))[0];
  const own = best(s.gear || []);
  if (own) return { say: temper(s) + "I put on the " + G[own].name + " against the chill.", steps: [{ act: "wear", item: own }] };
  if ((!chilled && !foul) || s.dressTry === q.dayNum(s.time) || URGENT.includes(goal)) return null; // sewing waits while he is after water, food or cover
  const ready = k => Object.entries(G[k].make).every(([m, n]) => s.inv[m] >= n);
  const near = k => Object.entries(G[k].make).every(([m, n]) => s.inv[m] >= n || (m === "leaves" && q.hasNear(s, "forage")));
  const item = best(Object.keys(G).filter(k => G[k].make && !(s.gear || []).includes(k) && near(k) && (ready(k) || !G[k].make.hides)));
  return item ? { say: temper(s) + "I need better cover, so I make a " + G[item].name + ".", steps: [{ act: "make", item }], made: true } : null;
}

// Too hot in heavy clothes at a clear midday: take off the cap if that is enough, else change into something light or take the coat off.
export function coolDue(s, act, goal, q) {
  if (!q.acts[act]?.labour || DRESS_SKIP.includes(goal) || q.isNight(s.time) || !["clear", "calm", "heat"].includes(q.weather(s)) || s.warmth < 60 || !q.overheating(s)) return null;
  const G = q.GARMENTS, { body, head } = s.worn || {}, say = temper(s) + "It is too hot for this, so I dress lighter.";
  if (head && (G[body]?.warm || 0) < q.HEAVY) return { say, steps: [{ act: "strip", item: "head" }] };
  const light = (s.gear || []).filter(k => G[k].slot === "body" && G[k].warm + (G[head]?.warm || 0) < q.HEAVY).sort((a, b) => G[b].rain - G[a].rain)[0];
  return { say, steps: [light ? { act: "wear", item: light } : { act: "strip", item: "body" }] };
}

// Soaked through: dry off under a shelter he has close by, else (out of the rain) by a fire. In rain an open fire does not dry him,
// so with no shelter in reach he builds one only when the wood is already in the pack. Returns { say, home, steps } or null.
const SOAKED = 60;
export const DRY = 25;
export function dryDue(s, act, goal, q) {
  if (!q.acts[act]?.labour || URGENT.includes(goal) || DRESS_SKIP.includes(goal) || s.wet < SOAKED) return null;
  const rain = ["drizzle", "rain", "storm", "thunder"].includes(q.weather(s)), covered = q.sheltered(s), say = temper(s) + "I'm soaked, so I dry off before going on.";
  const fire = !q.fireNear(s) && (s.inv.wood >= q.WOOD.fire || (!rain && q.hasNear(s, "forest"))) ? [{ act: "fire" }] : [];
  if (covered || q.home(s)) return { say, home: !covered, steps: s.inv.wood >= q.WOOD.fire ? fire : [] }; // he does not leave cover to fetch wood
  if (rain) return s.inv.wood >= q.WOOD.shelter ? { say, steps: [{ act: "shelter" }] } : null;
  return q.fireNear(s) || fire.length ? { say, steps: fire } : null;
}

// Wounds and sickness. Herbs in the pack are used before hard work. Without them, someone who knows herbs help looks for some when they grow
// near (a few tries, once a day). He who knows about herbs also knows when a case is severe: one he cannot treat makes him leave the job, once a day (insisting goes on).
const TRIES = 3, SEVERE = 2, HEALTH_SKIP = ["treat", "sleep", "eat", "cook", "drink", "boil", "fill"];
export function healthDue(s, act, goal, q) {
  if (!q.acts[act]?.labour || HEALTH_SKIP.includes(goal) || !(s.injury || s.illness)) return null;
  const what = s.injury >= s.illness ? "injury" : "illness", severe = Math.max(s.injury, s.illness) >= SEVERE;
  if (s.inv.herbs || s.inv.medicine) return { say: temper(s) + "I treat my " + what + " before going on.", tries: 0 };
  if (s.healTry === q.dayNum(s.time)) return null;
  const knows = q.knows(s, "treat"), tries = knows && q.hasNear(s, "forage") ? TRIES : 0;
  if (!knows || (!tries && !severe)) return null;
  return { say: tries ? temper(s) + "My " + what + " needs seeing to, so I look for herbs." : null, tries, fail: severe ? "My " + what + " is too bad to keep this up. I need herbs and rest." : null };
}

// A fire left behind on a long job. A burning fire a short walk away that is running low is fed before hard work, when it will be wanted
// (cold, or night on the way) and he carries wood. Once a command. True or false.
const FEED_RANGE = 6;
export function fireDue(s, act, goal, q) {
  if (!q.acts[act]?.labour || !q.acts[act].at || URGENT.includes(goal) || DRESS_SKIP.includes(goal) || s.inv.wood < q.WOOD.stoke) return false;
  if (s.warmth >= 60 && !["cold", "storm", "thunder"].includes(q.weather(s)) && !q.isNight(s.time) && !q.isNight(s.time + foresight(s))) return false;
  const gap = f => Math.abs(f.x - s.x) + Math.abs(f.y - s.y), live = (s.fires || []).filter(f => f.until > s.time);
  return !live.some(f => gap(f) <= 1) && live.some(f => gap(f) <= FEED_RANGE && f.until - s.time <= q.FIRE_LOW + gap(f));
}

// A fire before dark against night predators. From day 3 the engine rolls an encounter each night tick away from a fire
// (survival.js predatorRisk: forest and swamp worst, shelter a quarter, raw food draws them); at dusk, or already dark,
// with that risk at 1% a tick or more he lights a fire before carrying on with hard work, gathering the wood first.
// Urgent goals go first, a storm in the open makes it futile, and sleep has its own prep for this. Once a command
// (survival.js keeps the flag), so a fire that will not catch is not retried all evening.
const PRED_SKIP = ["fire", "stoke", "sleep", "shelter", "bed", "eat", "cook", "drink", "boil", "fill", "treat", "wait", "goto", "light", "raft", "enlarge", "launch", "flash", "respects"];
export function predatorDue(s, act, goal, q) {
  if (!q.acts[act]?.labour || PRED_SKIP.includes(goal)) return null;
  if (!q.isNight(s.time) && !q.isNight(s.time + foresight(s))) return null; // only as dusk draws in, or after dark
  if ((q.predatorRisk?.(s) ?? 0) < 0.01) return null; // a fire already, the first two days, or sheltered open ground
  if (["storm", "thunder"].includes(q.weather(s)) && !q.sheltered(s)) return null; // no fire lights in a storm in the open
  const known = s.predators?.sign > 0 || s.predators?.met === true;
  if (s.inv.wood < q.WOOD.fire && !q.hasNear(s, "forest")) {
    // No wood for a campfire: a torch in the pack is a small fire in the hand (a quarter of the risk).
    return s.inv.torch > 0 && !(s.torchUntil > s.time)
      ? { say: temper(s) + "Something hunts after dark and I have no wood for a fire, so I light a torch.", steps: [{ act: "light" }] } : null;
  }
  return { say: temper(s) + (known ? "Something hunts after dark, so I light a fire before night." : "Night is coming, so I light a fire before it is dark."), steps: [{ act: "fire" }] };
}

