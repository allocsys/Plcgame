// Clothing, wetness and beds: garments by slot, wear, how wet he is, beds of leaves,
// stiffness, overheating in heavy clothes, rest quality, and dressing.
import { DAY_LEN, SEASONS, isNight, seasonOf } from "../core/clock.js";
import { RATE } from "../core/needs.js";
import { clamp, isInt } from "../core/util.js";
import { weatherOf } from "../core/weather.js";
import { tentInsAt } from "./buildings.js";
import { caveHere, fireNear, hutCover, sheltered } from "../world/camp.js";

// ---- Clothing, wetness and beds ----
// A garment fills one slot and has warm (the share of cold it keeps out) and rain (the share of rain it sheds). Heavy warm clothes
// make a hot, clear midday uncomfortable. Everyone starts in what their background wears; the rest is made from leaves and hides.
// life is wear in ticks (s.wear[k] counts down while worn, faster at work and in foul weather): at a quarter left or less it keeps
// only half the cold and rain out, and it never falls apart to nothing, so he is never left naked mid-storm. Repair restores it.
export const GARMENTS = {
  shirt: { name: "shirt", slot: "body", warm: 0.08, rain: 0.05, life: 480 },
  suit: { name: "office suit", slot: "body", warm: 0.12, rain: 0.05, life: 480 },
  scrubs: { name: "scrubs", slot: "body", warm: 0.06, rain: 0.02, life: 384 },
  jacket: { name: "jacket", slot: "body", warm: 0.25, rain: 0.4, life: 960 },
  oilskin: { name: "oilskin coat", slot: "body", warm: 0.18, rain: 0.7, life: 960 },
  leafcloak: { name: "leaf cloak", slot: "body", warm: 0.15, rain: 0.35, life: 336, make: { leaves: 6 } },
  feathercloak: { name: "feather cloak", slot: "body", warm: 0.22, rain: 0.45, life: 720, make: { feathers: 6, leaves: 2 } },
  hidecoat: { name: "hide coat", slot: "body", warm: 0.35, rain: 0.55, life: 960, make: { hides: 3 } },
  hidecap: { name: "hide cap", slot: "head", warm: 0.1, rain: 0.2, life: 720, make: { hides: 1 } }
};

export const SLOTS = ["body", "head"], MAX_WARM = 0.6, MAX_RAIN = 0.8, HEAVY = 0.3;

export const BED = { leaves: 4 }, STIFF_TICKS = 12, SNUG = 1.15, HUT_REST = 1.3; // SNUG: a bed inside a shelter; a bed in a hut (HUT_REST) is the best rest there is

export const WET = { dryFire: 12, dryCover: 5, dryClear: 5, dryDamp: 2, chill: 100, sick: 0.04 }; // wetness per tick; WET.chill = wetness per point of chill

// How much of its protection a garment still gives: full until a quarter of its wear is left, then half (never none).
// No wear recorded (a state built by hand, an old save before cleanState fills it) counts as unworn.
export const wearFactor = (s, k) => GARMENTS[k] && isInt(s.wear?.[k]) && s.wear[k] <= GARMENTS[k].life / 4 ? 0.5 : 1;

export const clothes = s => {
  let warm = 0, rain = 0;
  for (const slot of SLOTS) { const k = s.worn?.[slot], g = GARMENTS[k]; if (g) { const f = wearFactor(s, k); warm += g.warm * f; rain += g.rain * f; } }
  return { warm: Math.min(MAX_WARM, warm), rain: Math.min(MAX_RAIN, rain) };
};

export const wetLabel = w => w >= 60 ? "soaked" : w >= 25 ? "wet" : w >= 8 ? "damp" : "dry";

// Beds sit on a tile like shelters do.
export const bedHere = s => (s.beds || []).includes(s.x + "," + s.y);

// Garment wear from a save or loot, for the garments actually owned: clamped to the garment's life, full when unrecorded.
export const cleanWear = (v, owned) => Object.fromEntries(owned.filter(k => GARMENTS[k]).map(k =>
  [k, isInt(v?.[k]) ? clamp(v[k], 0, GARMENTS[k].life) : GARMENTS[k].life]));

// Tired, hungry or thirsty (each below LOW) all make work harder.
export const stiff = s => (s.stiff || 0) > s.time; // a night on the bare ground

// A clear midday sun on heavy clothes (or heavy clothes right beside a fire) with no shade: thirst and tiredness come faster.
export const overheating = (s, world) => !sheltered(s, world) && ((weatherOf(s) === "heat" && !isNight(s.time) && (s.time % DAY_LEN) >= 2 && (s.time % DAY_LEN) < SEASONS[seasonOf(s)].nightFrom && clothes(s).warm >= 0.15)
  || (clothes(s).warm >= HEAVY && ((["clear", "calm"].includes(weatherOf(s)) && !isNight(s.time) && (s.time % DAY_LEN) >= 4 && (s.time % DAY_LEN) < 12) || fireNear(s))));

// How well a sleeper rests: shelters are floored with boughs, a bed makes the open ground tolerable, bare ground is the worst.
// Insulation adds a step of rest per level under a built roof (not the cave).
export const restQuality = (s, world) => (hutCover(s) ? (bedHere(s) ? HUT_REST : SNUG) : sheltered(s, world) ? (bedHere(s) ? SNUG : 1) : bedHere(s) ? 0.75 : RATE.sleepRough)
  + (sheltered(s, world) && !caveHere(s, world) ? tentInsAt(s, s.x, s.y) * 0.05 : 0); // the cave rests like a shelter; a hut alone rests like a bed under a roof

// Put a garment on: it leaves the pack, and whatever it replaces goes back into it.
export function wearIt(s, name) {
  const slot = GARMENTS[name].slot, old = s.worn?.[slot];
  s.gear = (s.gear || []).filter(g => g !== name);
  if (old) s.gear = [...new Set([...s.gear, old])].slice(-8);
  s.worn = { ...s.worn, [slot]: name };
  if (!isInt(s.wear?.[name])) s.wear = { ...s.wear, [name]: GARMENTS[name].life };
}
