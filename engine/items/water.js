// Water and food safety: sources and their pollution, sickness risk, carried water
// in containers, and validating saved water.
import Cd from "../character/conditions.js";
import { mods } from "../character/health.js";
import { DAY_LEN } from "../core/clock.js";
import { clamp, isInt } from "../core/util.js";
import { raining } from "../core/weather.js";
import Items from "./items.js";
import { nearTile, tile, walkable } from "../world/gen.js";
import { atSite } from "../world/kinds.js";

// ---- Water and food safety ----
// Every water source has a pollution level: the chance that a drink from it makes you ill before traits and health. Rainwater is cleanest, lake
// water is so-so and standing swamp water is bad. Boiling (a fire next to you) makes any of it safe. Raw food carries RAW_RISK (crab a little more, eggs less: items.js `eat.risk`),
// plus SPOIL_RISK once the oldest portion passes its risky age (items.js `life`); cooked food turns risky the same way, later.
// Cooking skill makes a cleaner job of raw food.
export const POLLUTION = { spring: 0, rain: 0.08, lake: 0.25, swamp: 0.55 };

const WATER_NAME = { spring: "spring water", rain: "rainwater", lake: "lake water", swamp: "swamp water" };

export const SPOIL_RISK = 0.25, SPOIL_AFTER = DAY_LEN, MAX_SICK = 0.9;

// The water you could drink at tile (x, y): rain (anywhere, cleanest), the lake when water is next to the tile, or swamp water on a swamp tile.
// { kind, name, pollution } or null.
export function waterAt(s, world, x, y) {
  const mk = kind => ({ kind, name: WATER_NAME[kind], pollution: POLLUTION[kind] });
  if (!walkable(world, x, y)) return null;
  if (atSite(world, "spring", x, y)) return mk("spring"); // clean and unlimited, rain or shine
  if (raining(s)) return mk("rain");
  if (nearTile(world, x, y, "W")) return mk("lake");
  return tile(world, x, y) === "M" ? mk("swamp") : null;
}

// Chance that something with this base risk makes the character ill: his stomach (iron gut, weak stomach) and being run down both count.
export const sickRisk = (s, base) => clamp(base * mods(s).sick * Cd.effects(s).sick * (s.hp < s.max * 0.5 ? 1.25 : 1), 0, MAX_SICK);

export const waterRisk = (s, src, boiled) => boiled || !src ? 0 : sickRisk(s, src.pollution);

// Carried water: s.water = { clean, dirty, risk } drinks. Rain caught in a container counts clean; lake and swamp water is dirty until
// boiled, and `risk` is the worst pollution in the dirty share (topping up with cleaner water never dilutes it). Capacity is whatever
// the containers in the pack hold (items.js `holds`); one flask and one pot can be made, loot may add more.
export const waterCap = s => Object.entries(Items).reduce((n, [k, it]) => n + (it.holds ? (s.inv?.[k] || 0) * it.holds : 0), 0);

export const canBoil = s => Object.entries(Items).some(([k, it]) => it.boils && s.inv?.[k] > 0);

export const carried = s => ({ clean: isInt(s.water?.clean) && s.water.clean > 0 ? s.water.clean : 0, dirty: isInt(s.water?.dirty) && s.water.dirty > 0 ? s.water.dirty : 0, risk: Number.isFinite(s.water?.risk) ? clamp(s.water.risk, 0, MAX_SICK) : 0 });

export const waterCarried = s => { const w = carried(s); return w.clean + w.dirty; };

export function setWater(s, clean, dirty, risk) { s.water = { clean, dirty, risk: dirty > 0 ? clamp(risk || 0, 0, MAX_SICK) : 0 }; return s.water; }

// Carried water from a save, reconciled with the containers owned: over capacity, the dirty share goes first; dirty water with no
// recorded risk counts as lake water. A save from before containers has no water at all and starts empty.
export function cleanWater(v, cap) {
  let clean = isInt(v?.clean) ? clamp(v.clean, 0, cap) : 0, dirty = isInt(v?.dirty) ? clamp(v.dirty, 0, cap) : 0;
  if (clean + dirty > cap) { dirty = Math.max(0, cap - clean); clean = Math.min(clean, cap); }
  const risk = dirty > 0 ? (Number.isFinite(v?.risk) && v.risk > 0 ? clamp(v.risk, 0, MAX_SICK) : POLLUTION.lake) : 0;
  return { clean, dirty, risk };
}
