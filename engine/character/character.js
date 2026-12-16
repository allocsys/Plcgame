let __api;
// The castaway: name, age, background, six stats and traits bought with points. Every positive trait has a related downside.
// Loaded by index.html (global `Character`) before survival.js, and by the tests (CommonJS). No DOM.
(function () {
  "use strict";
  const POINTS = 4, AGE = { min: 16, max: 70, def: 30 }, STAT = { min: 1, max: 5, def: 3, cost: 2 };
  // Stats run 1..5 and 3 is average (no effect). Each step above costs points from the same pool as traits; each step below gives them back.
  const STATS = {
    int: { name: "Intelligence", info: "learns faster, works more out unaided, thinks further ahead" },
    intuition: { name: "Intuition", info: "finds food, senses danger, avoids mishaps" },
    strength: { name: "Strength", info: "brings back more wood and meat and fights better, but eats more" },
    endurance: { name: "Endurance", info: "more health, tires and chills slower" },
    dex: { name: "Dexterity", info: "better and quicker work, quieter feet" },
    will: { name: "Willpower", info: "hunger, pain and illness hamper him less" }
  };
  const BACKGROUNDS = {
    castaway: { name: "Castaway", info: "Nobody in particular. No special training.", skills: {}, knows: [], wear: "shirt" },
    survivalist: { name: "Survivalist", info: "Knows to boil water, cook meat and keep off the bare ground.", skills: { firemaking: 3, foraging: 2, building: 2, crafting: 2 }, knows: ["boil", "cook", "bed", "storm", "treat"], wear: "jacket" },
    hunter: { name: "Hunter", info: "Quiet feet and a steady hand.", skills: { hunting: 3, sneaking: 3, fighting: 2 }, knows: ["cook", "storm"], wear: "jacket" },
    fisher: { name: "Fisher", info: "Grew up on boats.", skills: { fishing: 4, cooking: 2, crafting: 1 }, knows: ["cook"], wear: "oilskin" },
    medic: { name: "Medic", info: "Knows what dirty water does to a body.", skills: { medicine: 4, cooking: 1 }, knows: ["boil", "cook", "treat"], wear: "scrubs" },
    office: { name: "Office worker", info: "Has never lit a fire without a lighter.", skills: {}, knows: [], wear: "suit" }
  };
  // Effects: hp adds to max health; hunger, thirst, tire, cold, sick, heal (time to heal) and learn multiply; sneak and work add to odds; hurt adds injury levels taken.
  const TRAITS = {
    featherweight: { name: "Featherweight", cost: 3, up: "light and quiet", down: "frail: less health, injuries hit harder", fx: { sneak: 0.15, hp: -4, hurt: 1 } },
    bigBuild: { name: "Big build", cost: 3, up: "tough", down: "heavy: eats more and is noisy", fx: { hp: 6, hunger: 1.25, sneak: -0.15 } },
    ironGut: { name: "Iron gut", cost: 3, up: "rarely sick from food or water", down: "big appetite to go with it", fx: { sick: 0.4, hunger: 1.15 } },
    warmBlooded: { name: "Warm blooded", cost: 2, up: "shrugs off the cold", down: "sweats it out: gets thirsty faster", fx: { cold: 0.7, thirst: 1.2 } },
    quickLearner: { name: "Quick learner", cost: 3, up: "skills grow faster", down: "restless mind: tires faster", fx: { learn: 1.5, tire: 1.15 } },
    nimble: { name: "Nimble", cost: 2, up: "good with his hands", down: "lean: feels the cold", fx: { work: 0.08, cold: 1.2 } },
    cautious: { name: "Cautious", cost: 0, up: "sees to hunger, thirst and rest early", down: "stops often, so gets less done", fx: { caution: 10 } },
    reckless: { name: "Reckless", cost: 0, up: "pushes on and gets more done", down: "leaves food, water and rest late", fx: { caution: -10 } },
    weakStomach: { name: "Weak stomach", cost: -3, up: "", down: "gets sick easily", fx: { sick: 1.6 } },
    clumsy: { name: "Clumsy", cost: -2, up: "", down: "worse at every job", fx: { work: -0.08 } },
    chilly: { name: "Feels the cold", cost: -2, up: "", down: "loses warmth faster", fx: { cold: 1.35 } },
    glutton: { name: "Glutton", cost: -2, up: "", down: "always hungry", fx: { hunger: 1.3 } },
    slowHealer: { name: "Slow healer", cost: -2, up: "", down: "health comes back slowly", fx: { heal: 2 } },
    slowLearner: { name: "Slow learner", cost: -2, up: "", down: "skills grow slowly", fx: { learn: 0.7 } },
    // Social traits (Companion C3): they move relation, persuasion and grievance (actors/bond.js,
    // talk.js, conduct.js), not the body — fx stays empty except wary's caution. They matter on
    // both sides: a loyal hero is trusted sooner, a proud companion resents orders.
    loyal: { name: "Loyal", cost: 2, up: "sticks with the party, forgives a rough leader longer", down: "slow to walk away from a bad situation", fx: {} },
    fairMinded: { name: "Fair-minded", cost: 1, up: "trusted to share things out evenly", down: "hates favoritism, including their own", fx: {} },
    pragmatic: { name: "Pragmatic", cost: 1, up: "judges a plan by whether it works", down: "little patience for comfort or ceremony", fx: {} },
    stubborn: { name: "Stubborn", cost: -1, up: "hard to shift once set on a course", down: "resists being talked round", fx: {} },
    proud: { name: "Proud", cost: -1, up: "carries themselves like a leader", down: "resents taking orders", fx: {} },
    wary: { name: "Wary", cost: -1, up: "slow to trust strangers and schemes", down: "starts every alliance at arm's length", fx: { caution: 5 } }
  };
  const clampInt = (v, lo, hi, d) => Number.isFinite(v) ? Math.max(lo, Math.min(hi, Math.round(v))) : d;
  const spent = c => c.traits.reduce((n, t) => n + TRAITS[t].cost, 0) + Object.keys(STATS).reduce((s, k) => s + ((c[k] ?? STAT.def) - STAT.def) * STAT.cost, 0);
  function clean(v) {
    const o = v && typeof v === "object" ? v : {};
    const out = {
      name: typeof o.name === "string" ? o.name.trim().slice(0, 30) : "",
      age: clampInt(o.age, AGE.min, AGE.max, AGE.def),
      ...Object.fromEntries(Object.keys(STATS).map(k => [k, clampInt(o[k], STAT.min, STAT.max, STAT.def)])),
      bg: Object.hasOwn(BACKGROUNDS, o.bg) ? o.bg : "castaway",
      traits: [...new Set(Array.isArray(o.traits) ? o.traits : [])].filter(t => typeof t === "string" && Object.hasOwn(TRAITS, t)).sort()
    };
    if (out.traits.includes("cautious") && out.traits.includes("reckless")) out.traits = out.traits.filter(t => t !== "cautious" && t !== "reckless"); // one temperament at most
    if (spent(out) > POINTS) { out.traits = out.traits.filter(t => TRAITS[t].cost < 0); for (const k in STATS) out[k] = Math.min(out[k], STAT.def); }
    return out;
  }
  const MUL = ["hunger", "thirst", "tire", "cold", "sick", "heal", "learn", "grit"];
  // All effects of a character combined: traits, age and stats. haul adds to yields, fight and sense to odds; grit multiplies what strain costs.
  function mods(c) {
    const m = { caution: 0, hp: 0, sneak: 0, work: 0, hurt: 0, hunger: 1, thirst: 1, tire: 1, cold: 1, sick: 1, heal: 1, learn: 1, grit: 1, haul: 0, fight: 0, sense: 0 };
    if (!c) return m;
    for (const t of c.traits || []) for (const [k, x] of Object.entries(TRAITS[t]?.fx || {})) m[k] = MUL.includes(k) ? m[k] * x : m[k] + x;
    const age = c.age ?? AGE.def;
    if (age < 22) { m.tire *= 0.9; m.hunger *= 1.1; }
    if (age > 50) { m.hp -= 3; m.tire *= 1.15; m.heal *= 1.5; }
    const d = k => (c[k] ?? STAT.def) - STAT.def;
    m.learn *= [0.5, 0.75, 1, 1.25, 1.5][d("int") + 2];
    m.sense += 0.04 * d("intuition");
    m.haul += 0.05 * d("strength"); m.fight += 0.05 * d("strength"); m.hunger *= 1 + 0.05 * d("strength");
    m.hp += 2 * d("endurance"); m.tire *= 1 - 0.07 * d("endurance"); m.cold *= 1 - 0.07 * d("endurance");
    m.work += 0.03 * d("dex"); m.sneak += 0.04 * d("dex");
    m.grit *= 1 - 0.1 * d("will");
    return m;
  }
  // ---- Skills: xp per skill; level n starts at 10 * n^2 xp. ----
  const SKILLS = ["fishing", "hunting", "firemaking", "foraging", "building", "crafting", "cooking", "medicine", "sneaking", "fighting"], MAX_LEVEL = 10;
  const xpFor = n => 10 * n * n;
  const levelOf = xp => Math.min(MAX_LEVEL, Math.floor(Math.sqrt(Math.max(0, xp || 0) / 10)));
  const startXp = c => Object.fromEntries(SKILLS.map(k => [k, xpFor(BACKGROUNDS[c.bg]?.skills[k] || 0)]));
  const cleanXp = (v, c) => { const base = startXp(c); for (const k of SKILLS) if (Number.isFinite(v?.[k])) base[k] = Math.max(0, Math.min(xpFor(MAX_LEVEL), v[k])); return base; };
  // ---- Knowledge: what the castaway knows to do when told something vague. Orders are always obeyed; knowledge only decides the preparation. ----
  // Sources: background, a skill level, intelligence (clever people work the basics out) and lessons learned the hard way
  // (one mistake is enough for most people, two for a slow mind).
  const TOPICS = {
    boil: "Boils water before drinking it", cook: "Cooks raw food before eating", bed: "Sleeps under cover, not on bare ground",
    storm: "Builds a shelter before waiting out a storm", treat: "Looks for herbs to treat wounds and illness",
    hunger: "Sorts out food early, having gone badly hungry", thirst: "Looks for water early, having gone badly thirsty", energy: "Rests early, having collapsed once"
  };
  const KNOW_SKILL = { boil: ["medicine", 2], cook: ["cooking", 2], bed: ["building", 3], storm: ["building", 2], treat: ["medicine", 1] };
  const KNOW_INT = { 4: ["boil", "cook"], 5: ["boil", "cook", "bed", "storm"] };
  const lessonsNeeded = c => (c?.int ?? STAT.def) <= 2 ? 2 : 1;
  function knows(c, xp, lessons, topic) {
    if (!Object.hasOwn(TOPICS, topic)) return false;
    if (BACKGROUNDS[c?.bg]?.knows.includes(topic)) return true;
    const [sk, lv] = KNOW_SKILL[topic] || []; // some things are only learned the hard way
    if (sk && levelOf(xp?.[sk]) >= lv) return true;
    if (Object.entries(KNOW_INT).some(([n, list]) => (c?.int ?? STAT.def) >= +n && list.includes(topic))) return true;
    return (lessons?.[topic] || 0) >= lessonsNeeded(c);
  }
  const cleanLessons = v => Object.fromEntries(Object.keys(TOPICS).map(k => [k, Number.isFinite(v?.[k]) ? Math.max(0, Math.min(9, Math.floor(v[k]))) : 0]));
  const api = { TOPICS, knows, cleanLessons, lessonsNeeded, SKILLS, MAX_LEVEL, xpFor, levelOf, startXp, cleanXp, POINTS, AGE, STAT, STATS, BACKGROUNDS, TRAITS, clean, spent, mods };
  __api = api;
})();
export default __api;
