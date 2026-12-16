// The companion dog (brainstorm 2): a wild dog drawn to camp, won over with food,
// who follows, hunts, warns of predators and can be hurt, leave or die.
import { level } from "../character/health.js";
import Mood from "../character/mood.js";
import { DAY_LEN, dayNum, isNight, seasonOf } from "../core/clock.js";
import { clamp, isInt, seeded } from "../core/util.js";
import { weatherOf } from "../core/weather.js";
import { FOOD, foodName } from "../items/food.js";
import { fireNear, sheltered } from "../world/camp.js";
import { DIRS, inside, neighbours, walkable } from "../world/gen.js";

// ---- Companion dog (brainstorm 2) ----
// One wild dog per island. He is drawn to the camp from day 3 by firelight and the smell of food
// (by day 6 hunger brings him anyway), so arrival is deterministic and discoverable without a map
// hunt. Feeding wins trust — the first portion of a day counts most, so taming takes days, not a
// spam of portions — and at trust 90 he is tamed, named from the world seed, and follows unless
// told to stay. Saved additively as s.dog { state, trust, hunger, hp, injury, name, following,
// x, y, seen, fedDay, feeds, goneAt }; hunger is fullness like the castaway's (100 = full). An old
// save has a wild dog still to come; no SAVE_V bump. Benefits are bounded and only while he is
// with you, fed and not badly hurt (dogWith): hunt odds, a retrieved portion now and then,
// predator warning (earlier sign, easier waking, a little less risk), and company (mood.js: a
// companion driver, days alone and the lonely effect suppressed). He can be hurt in boar and
// predator fights and by storm exposure, treated with herbs or medicine, and can die; starved of
// food and trust he leaves, and may come back days later to a camp that smells of food again.
// A dog told to stay scavenges around the camp, so his hunger never falls below a floor while he
// waits there. All numbers are starting values.
export const DOG = { fromDay: 3, byDay: 6, tameAt: 90, leaveAt: 30, hp: 10, hunt: 0.08, retrieve: 0.2, wake: 0.15, pred: 0.75, returnAfter: 72 };

const DOG_NAMES = ["Bracken", "Pip", "Sorrel", "Tarn", "Moss", "Juniper", "Flint", "Wren", "Alder", "Briar", "Clover", "Rowan"];

export const dogName = seed => DOG_NAMES[Math.floor(seeded((isInt(seed) ? seed : 1) * 104729 + 977)() * DOG_NAMES.length) % DOG_NAMES.length];

export const emptyDog = seed => ({ state: "wild", trust: 0, hunger: 55, hp: DOG.hp, injury: 0, name: dogName(seed), following: false, x: null, y: null, seen: false, fedDay: 0, feeds: 0, goneAt: null });

const DOG_STATES = ["wild", "taming", "tamed", "gone", "dead"];

export function cleanDog(v, world, time, seed) {
  const d = emptyDog(seed);
  if (!v || typeof v !== "object") return d;
  d.state = DOG_STATES.includes(v.state) ? v.state : "wild";
  d.trust = Number.isFinite(v.trust) ? clamp(Math.round(v.trust), 0, 100) : 0;
  d.hunger = Number.isFinite(v.hunger) ? clamp(Math.round(v.hunger), 0, 100) : 55;
  d.hp = Number.isFinite(v.hp) ? clamp(Math.round(v.hp), 0, DOG.hp) : DOG.hp;
  d.injury = level(v.injury);
  d.name = typeof v.name === "string" && v.name.trim() ? v.name.trim().slice(0, 24) : d.name;
  d.seen = v.seen === true || d.state !== "wild";
  d.following = v.following === true && d.state === "tamed";
  if (isInt(v.x) && isInt(v.y) && (!world || inside(world, v.x, v.y) && walkable(world, v.x, v.y))) { d.x = v.x; d.y = v.y; }
  d.fedDay = isInt(v.fedDay) && v.fedDay > 0 ? Math.min(v.fedDay, dayNum(time)) : 0;
  d.feeds = isInt(v.feeds) ? clamp(v.feeds, 0, 99) : 0;
  d.goneAt = isInt(v.goneAt) && v.goneAt >= 0 ? Math.min(v.goneAt, time) : null;
  if (d.hp <= 0 && d.state !== "wild") { d.state = "dead"; d.following = false; }
  if (d.state === "dead" || d.state === "gone") d.following = false;
  if (d.state === "tamed" && d.trust < DOG.leaveAt) d.trust = DOG.leaveAt; // a tamed dog in a save keeps the bond he had
  return d;
}

// The dog as things stand, defaults filled, without mutating a hand-built state.
export const dogOf = s => cleanDog(s?.dog, null, s?.time || 0, s?.wseed);

export const dogPresent = s => { const d = dogOf(s); return d.seen && ["wild", "taming", "tamed"].includes(d.state) && d.hp > 0; };

export const dogTamed = s => dogOf(s).state === "tamed" && dogOf(s).hp > 0;

export const dogDist = s => { const d = dogOf(s); return d.x == null ? Infinity : Math.abs(d.x - s.x) + Math.abs(d.y - s.y); };

export const dogNear = s => dogPresent(s) && dogDist(s) <= 1;

// With you and fit to help: the gate on every benefit, so a starved or badly hurt dog helps nobody.
export const dogWith = s => { const d = dogOf(s); return d.state === "tamed" && d.hp > 0 && d.following && d.hunger >= 15 && d.injury < 2; };

export const dogPos = s => { const d = dogOf(s); return dogPresent(s) && d.x != null ? { x: d.x, y: d.y } : null; };

export const dogLabel = s => { const d = dogOf(s);
  return d.state === "dead" ? d.name + " (dead)" : d.state === "gone" ? d.name + " (gone)"
    : d.state === "wild" ? "a wild dog" : d.name + " (" + d.state + ", trust " + Math.round(d.trust) + ", " + (d.hunger < 20 ? "hungry" : d.hunger < 45 ? "peckish" : "fed") + (d.injury ? ", hurt" : "") + (d.state === "tamed" ? d.following ? ", following" : ", staying" : "") + ")"; };

// What a portion does for the dog: belly and trust. Scraps first (raw meat and fish are his
// favourites and the castaway's least safe food), berries last and least convincing.
export const DOG_FOOD = { meat: { gain: 55, trust: 34 }, fish: { gain: 45, trust: 28 }, crab: { gain: 35, trust: 24 }, eggs: { gain: 35, trust: 22 }, cooked: { gain: 55, trust: 32 }, stew: { gain: 60, trust: 34 }, soup: { gain: 45, trust: 26 }, trailmix: { gain: 50, trust: 28 }, dried: { gain: 50, trust: 28 }, salted: { gain: 50, trust: 28 }, jam: { gain: 25, trust: 16 }, berries: { gain: 20, trust: 14 } };

const DOG_PREF = Object.keys(DOG_FOOD);

export const dogFood = (s, want) => DOG_FOOD[want] && s.inv?.[want] > 0 ? want : DOG_PREF.find(k => s.inv?.[k] > 0) || null;

// Feed one portion (already chosen and in the pack). Mutates state; returns the log line.
export function feedDog(s, item) {
  const d = s.dog = dogOf(s), f = DOG_FOOD[item], day = dayNum(s.time);
  const today = d.fedDay === day ? d.feeds : 0;
  const gain = today === 0 ? f.trust : today === 1 ? Math.ceil(f.trust / 3) : 5; // the first portion of the day wins him; more mostly fills him
  d.fedDay = day; d.feeds = today + 1;
  d.hunger = clamp(d.hunger + f.gain, 0, 100);
  d.trust = clamp(d.trust + gain, 0, 100);
  if (d.state === "wild") d.state = "taming";
  const who = d.state === "tamed" ? d.name : "The dog";
  if (d.state === "taming" && d.trust >= DOG.tameAt) {
    d.state = "tamed"; d.following = true;
    return "You feed the dog " + foodName(item) + ". He eats from your hand, then presses against your leg and stays. He is yours now: you call him " + d.name + ".";
  }
  return "You feed " + who.toLowerCase() + " " + foodName(item) + ". " + (d.state === "tamed"
    ? d.name + " wags his whole body and licks your hand clean."
    : d.trust >= 60 ? "He takes it gently now, and does not back away."
    : d.trust >= 30 ? "He snatches it and eats a few paces off, watching you."
    : "He grabs it and bolts a little way off to eat, eyes on you.");
}

// The dog is hurt in a fight he threw himself into. Only a dog who is with you risks it.
export function dogHurt(s, rng, p, cause) {
  const d = dogOf(s);
  if (!dogWith(s) || dogDist(s) > 2 || rng() >= p) return []; // only a dog beside this actor risks it (C4)
  s.dog = d;
  d.injury = level(d.injury + 1); d.hp = Math.max(0, d.hp - 3);
  if (d.hp <= 0) { d.state = "dead"; d.following = false; return [d.name + " is killed " + cause + ". You bury him where he fell."]; }
  return [d.name + " is hurt " + cause + " (injury " + d.injury + "). Herbs or medicine would help him (treat the dog)."];
}

const dogBeside = (s, world) => { // a walkable tile beside the castaway, deterministic in the seed
  const rot = Math.abs(isInt(s.wseed) ? s.wseed : 1) % 4;
  for (let n = 0; n < 4; n++) { const [dx, dy] = DIRS[(n + rot) % 4]; if (walkable(world, s.x + dx, s.y + dy)) return [s.x + dx, s.y + dy]; }
  return [s.x, s.y];
};

// One tick of the dog: arrival, hunger and trust, weather, wounds, and trotting after you.
// He never blocks a path and draws no rolls while wild, so early-game dice are untouched.
export function dogTick(s, mode, rng, world, notes) {
  if (!world || s.hp <= 0 || s.over) return;
  const d = s.dog = dogOf(s), day = dayNum(s.time);
  const drawn = fireNear(s) || FOOD.some(k => s.inv?.[k] > 0) || sheltered(s, world);
  if (!d.seen && d.state === "wild" && day >= DOG.fromDay && (drawn || day >= DOG.byDay)) {
    [d.x, d.y] = dogBeside(s, world); d.seen = true;
    notes.push("A lean wild dog has come to the edge of your camp, drawn by " + (fireNear(s) ? "the firelight" : "the smell of food") + ". He watches you, hungry and wary. Feeding him might win him over (feed the dog).");
    return;
  }
  if (d.state === "gone" && d.goneAt != null && s.time - d.goneAt >= DOG.returnAfter && drawn) {
    [d.x, d.y] = dogBeside(s, world); d.seen = true; d.hunger = 45; d.trust = Math.min(d.trust, 45);
    d.state = d.trust > 0 ? "taming" : "wild"; d.goneAt = null;
    notes.push(d.name + " comes back to the edge of camp, thin and wary, drawn by the smell of food. Feeding him might win him over again.");
    return;
  }
  if (!dogPresent(s)) return;
  const before = d.hunger, dist = dogDist(s), waiting = d.state === "tamed" && !d.following && dist > 3;
  const cover = (d.following || dist <= 1) && sheltered(s, world);
  const foul = ["storm", "thunder", "cold", "rain"].includes(weatherOf(s));
  let drain = mode === "sleep" ? 0.4 : d.following ? 0.8 : 0.55;
  if (foul && !cover) drain += 0.4; // weather and season bite an unsheltered dog; sharing your cover spares him
  if (seasonOf(s) === "winter" && isNight(s.time) && !cover) drain += 0.2;
  d.hunger = clamp(d.hunger - drain, waiting ? 30 : d.state === "wild" ? 30 : 0, 100); // a waiting or wild dog scavenges; a fed bond must be kept up
  if (d.state !== "wild") {
    if (s.time % DAY_LEN === 0 && d.hunger >= 30) d.trust = clamp(d.trust + 2, 0, 100); // days together, fed, build trust too
    if (d.hunger < 20 && !waiting) d.trust = clamp(d.trust - (d.hunger <= 0 ? 0.6 : 0.3), 0, 100);
    for (const [at, line] of [[30, d.name + " is hungry. He needs feeding (feed the dog)."], [15, d.name + " is very hungry and whining at your heels."], [0, d.name + " is starving."]])
      if (before > at && d.hunger <= at) notes.push(line);
    if (d.state === "tamed" && d.trust < DOG.leaveAt && !waiting) {
      d.state = "gone"; d.following = false; d.goneAt = s.time;
      notes.push(d.name + " slips away in the night, too hungry and too little trusted to stay.");
      notes.push(...Mood.grant(s, "homesick"));
      return;
    }
    if (d.state === "taming" && d.trust <= 0 && d.hunger <= 0) {
      d.state = "gone"; d.goneAt = s.time;
      notes.push("The dog gives up on you and melts back into the trees.");
      return;
    }
  }
  // Wounds: a bad one bleeds, a mild one mends on a full belly; storm exposure can hurt him.
  if (d.injury >= 2 && s.time % 6 === 0) d.hp = Math.max(0, d.hp - 1);
  else if (d.injury === 1 && d.hunger > 50 && rng() < 0.03) { d.injury = 0; notes.push(d.name + "'s wound has healed over."); }
  if (d.injury < 2 && d.hunger > 50 && d.hp < DOG.hp && s.time % 12 === 0) d.hp++;
  if (foul && !cover && ["storm", "thunder"].includes(weatherOf(s)) && d.state !== "wild" && rng() < 0.01) {
    d.injury = level(d.injury + 1); d.hp = Math.max(0, d.hp - 2);
    notes.push(d.name + " is hurt out in the storm. Sharing shelter would spare him.");
  }
  if (d.hp <= 0) {
    d.state = "dead"; d.following = false;
    notes.push(d.name + " dies of his wounds. You bury him by the camp.");
    notes.push(...Mood.grant(s, "homesick"));
    return;
  }
  if (d.state === "tamed") s.effects = (s.effects || []).filter(e => e.kind !== "lonely"); // company, quietly
  // Trotting after you: a tile a tick, two when left well behind. Greedy and deterministic;
  // if no step closes the gap he waits where he is rather than blocking anything.
  if (d.following && d.x != null) {
    for (let step = 0, steps = dogDist(s) > 5 ? 2 : 1; step < steps && dogDist(s) > 1; step++) {
      const here = dogDist(s), next = neighbours(world, d.x, d.y).filter(([a, b]) => walkable(world, a, b))
        .sort((p, q) => Math.abs(p[0] - s.x) + Math.abs(p[1] - s.y) - (Math.abs(q[0] - s.x) + Math.abs(q[1] - s.y)))[0];
      if (!next || Math.abs(next[0] - s.x) + Math.abs(next[1] - s.y) >= here) break;
      [d.x, d.y] = next;
    }
  }
}
