// The castaway: name, age, background, intelligence and traits bought with points. Every positive trait has a related downside.
// Loaded by index.html (global `Character`) before survival.js, and by the tests (CommonJS). No DOM.
(function () {
  "use strict";
  const POINTS = 4, AGE = { min: 16, max: 70, def: 30 }, INT = { min: 1, max: 5, def: 3, cost: 2 };
  const BACKGROUNDS = {
    castaway: { name: "Castaway", info: "Nobody in particular. No special training.", skills: {} },
    survivalist: { name: "Survivalist", info: "Knows to boil water, cook meat and keep off the bare ground.", skills: { firemaking: 3, foraging: 2, building: 2, crafting: 2 } },
    hunter: { name: "Hunter", info: "Quiet feet and a steady hand.", skills: { hunting: 3, sneaking: 3, fighting: 2 } },
    fisher: { name: "Fisher", info: "Grew up on boats.", skills: { fishing: 4, cooking: 2, crafting: 1 } },
    medic: { name: "Medic", info: "Knows what dirty water does to a body.", skills: { medicine: 4, cooking: 1 } },
    office: { name: "Office worker", info: "Has never lit a fire without a lighter.", skills: {} }
  };
  // Effects: hp adds to max health; hunger, thirst, tire, cold, sick, heal (time to heal) and learn multiply; sneak and work add to odds; hurt adds injury levels taken.
  const TRAITS = {
    featherweight: { name: "Featherweight", cost: 3, up: "light and quiet", down: "frail: less health, injuries hit harder", fx: { sneak: 0.15, hp: -4, hurt: 1 } },
    bigBuild: { name: "Big build", cost: 3, up: "tough", down: "heavy: eats more and is noisy", fx: { hp: 6, hunger: 1.25, sneak: -0.15 } },
    ironGut: { name: "Iron gut", cost: 3, up: "rarely sick from food or water", down: "big appetite to go with it", fx: { sick: 0.4, hunger: 1.15 } },
    warmBlooded: { name: "Warm blooded", cost: 2, up: "shrugs off the cold", down: "sweats it out: gets thirsty faster", fx: { cold: 0.7, thirst: 1.2 } },
    quickLearner: { name: "Quick learner", cost: 3, up: "skills grow faster", down: "restless mind: tires faster", fx: { learn: 1.5, tire: 1.15 } },
    nimble: { name: "Nimble", cost: 2, up: "good with his hands", down: "lean: feels the cold", fx: { work: 0.08, cold: 1.2 } },
    weakStomach: { name: "Weak stomach", cost: -3, up: "", down: "gets sick easily", fx: { sick: 1.6 } },
    clumsy: { name: "Clumsy", cost: -2, up: "", down: "worse at every job", fx: { work: -0.08 } },
    chilly: { name: "Feels the cold", cost: -2, up: "", down: "loses warmth faster", fx: { cold: 1.35 } },
    glutton: { name: "Glutton", cost: -2, up: "", down: "always hungry", fx: { hunger: 1.3 } },
    slowHealer: { name: "Slow healer", cost: -2, up: "", down: "health comes back slowly", fx: { heal: 2 } },
    slowLearner: { name: "Slow learner", cost: -2, up: "", down: "skills grow slowly", fx: { learn: 0.7 } }
  };
  const clampInt = (v, lo, hi, d) => Number.isFinite(v) ? Math.max(lo, Math.min(hi, Math.round(v))) : d;
  const spent = c => c.traits.reduce((n, t) => n + TRAITS[t].cost, 0) + (c.int - INT.def) * INT.cost;
  function clean(v) {
    const o = v && typeof v === "object" ? v : {};
    const out = {
      name: typeof o.name === "string" ? o.name.trim().slice(0, 30) : "",
      age: clampInt(o.age, AGE.min, AGE.max, AGE.def),
      int: clampInt(o.int, INT.min, INT.max, INT.def),
      bg: Object.hasOwn(BACKGROUNDS, o.bg) ? o.bg : "castaway",
      traits: [...new Set(Array.isArray(o.traits) ? o.traits : [])].filter(t => typeof t === "string" && Object.hasOwn(TRAITS, t)).sort()
    };
    if (spent(out) > POINTS) { out.traits = out.traits.filter(t => TRAITS[t].cost < 0); out.int = Math.min(out.int, INT.def); }
    return out;
  }
  const MUL = ["hunger", "thirst", "tire", "cold", "sick", "heal", "learn"];
  // All effects of a character combined: traits, age and intelligence.
  function mods(c) {
    const m = { hp: 0, sneak: 0, work: 0, hurt: 0, hunger: 1, thirst: 1, tire: 1, cold: 1, sick: 1, heal: 1, learn: 1 };
    if (!c) return m;
    for (const t of c.traits || []) for (const [k, x] of Object.entries(TRAITS[t]?.fx || {})) m[k] = MUL.includes(k) ? m[k] * x : m[k] + x;
    const age = c.age ?? AGE.def;
    if (age < 22) { m.tire *= 0.9; m.hunger *= 1.1; }
    if (age > 50) { m.hp -= 3; m.tire *= 1.15; m.heal *= 1.5; }
    m.learn *= [0.5, 0.75, 1, 1.25, 1.5][(c.int ?? INT.def) - 1];
    return m;
  }
  // ---- Skills: xp per skill; level n starts at 10 * n^2 xp. ----
  const SKILLS = ["fishing", "hunting", "firemaking", "foraging", "building", "crafting", "cooking", "medicine", "sneaking", "fighting"], MAX_LEVEL = 10;
  const xpFor = n => 10 * n * n;
  const levelOf = xp => Math.min(MAX_LEVEL, Math.floor(Math.sqrt(Math.max(0, xp || 0) / 10)));
  const startXp = c => Object.fromEntries(SKILLS.map(k => [k, xpFor(BACKGROUNDS[c.bg]?.skills[k] || 0)]));
  const cleanXp = (v, c) => { const base = startXp(c); for (const k of SKILLS) if (Number.isFinite(v?.[k])) base[k] = Math.max(0, Math.min(xpFor(MAX_LEVEL), v[k])); return base; };
  const api = { SKILLS, MAX_LEVEL, xpFor, levelOf, startXp, cleanXp, POINTS, AGE, INT, BACKGROUNDS, TRAITS, clean, spent, mods };
  if (typeof module !== "undefined" && module.exports) module.exports = api; else globalThis.Character = api;
})();
