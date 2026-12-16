// Deprivation. One entry per thing he can go without; every effect is data.
//  Short term: stages by how low the need is right now; gone once he eats, drinks or sleeps.
//  Long term: a debt (0..100) that builds while he keeps going without, and pays off slowly; it has its own stages.
// Effects: penalty (worse odds, slower, smaller hauls), haul, tire / cold / sick / heal / learn (multipliers), maxHp (health lost),
// accident (chance of getting hurt at work), fog (clouded judgement), shuns (acts he will not choose for himself; a typed order still goes ahead). To add a condition, add an entry.
(function () {
  "use strict";
  const CONDITIONS = {
    sleep: {
      need: "energy", rate: "tire", gain: { under35: 0.5, under20: 1.5 }, rest: { sleeping: 3, ok: 0.1 },
      now: [
        { under: 35, label: "tired", penalty: 0.01 },
        { under: 20, label: "exhausted", penalty: 0.05, accident: 0.04, fog: 1, shuns: ["hunt"] },
        { under: 8, label: "dead on your feet", penalty: 0.1, accident: 0.1, fog: 2, shuns: ["hunt"] }
      ],
      long: [
        { from: 30, label: "short of sleep", learn: 0.8, sick: 1.2, heal: 1.25, fog: 1 },
        { from: 65, label: "badly sleep-deprived", penalty: 0.05, learn: 0.5, sick: 1.5, heal: 2, fog: 2 }
      ]
    },
    food: {
      need: "hunger", rate: "hunger", gain: { under35: 0.5, under20: 1.5 }, rest: { ok: 0.5 },
      now: [
        { under: 35, label: "hungry", haul: -0.05 },
        { under: 20, label: "starving", penalty: 0.05, haul: -0.15, tire: 1.15, cold: 1.15 },
        { under: 8, label: "weak with hunger", penalty: 0.1, haul: -0.25, tire: 1.3, cold: 1.3, fog: 1 }
      ],
      long: [
        { from: 30, label: "underfed", maxHp: 2, haul: -0.05, cold: 1.1 },
        { from: 65, label: "malnourished", penalty: 0.05, maxHp: 5, haul: -0.15, cold: 1.25 }
      ]
    },
    water: {
      need: "thirst", rate: "thirst", gain: { under35: 0.7, under20: 2 }, rest: { ok: 0.7 },
      now: [
        { under: 35, label: "thirsty", penalty: 0.01 },
        { under: 20, label: "parched", penalty: 0.05, tire: 1.2, fog: 1 },
        { under: 8, label: "badly dehydrated", penalty: 0.1, tire: 1.4, fog: 2 }
      ],
      long: [
        { from: 30, label: "dried out", tire: 1.1, sick: 1.2 },
        { from: 65, label: "chronically dehydrated", penalty: 0.05, tire: 1.25, sick: 1.5 }
      ]
    }
  };
  // Illness symptom stages, by severity level (s.illness 0..3, the saved field as it always was).
  // This is the one place illness bends the body: penalty (odds and, through strain, pace), drain
  // (hunger/thirst while awake), rest (sleep energy), wake (predator waking), fog, vomit (chance a
  // tick awake, survival.js) and shuns. The mood side (mood.js feverish) only pulls mood and avoids
  // hunts; it carries no second copy of these numbers. hint is the remedy wording HUD/journal show.
  const ILLNESS = [null,
    { label: "queasy", penalty: 0.03, drain: 1.1, rest: 0.95, wake: -0.03, fog: 0, vomit: 0, shuns: [],
      why: "slightly worse odds, needs drain faster, poor rest", hint: "rest warm and dry; herb tea or broth helps" },
    { label: "feverish", penalty: 0.07, drain: 1.25, rest: 0.85, wake: -0.1, fog: 1, vomit: 0.03, shuns: ["hunt"],
      why: "worse odds and slower work, needs drain much faster, poor rest, sleeps through danger, may vomit, will not choose a hunt",
      hint: "medicine or herbs, herb tea or broth, and rest under cover" },
    { label: "delirious", penalty: 0.12, drain: 1.4, rest: 0.7, wake: -0.18, fog: 2, vomit: 0.06, shuns: ["hunt"],
      why: "much worse odds and slow work, needs drain fast, wretched rest, clouded judgement, may vomit, will not choose a hunt",
      hint: "medicine and rest in a hut or shelter; do not work through it" }];
  const illnessStage = s => ILLNESS[Math.max(0, Math.min(3, Number.isInteger(s?.illness) ? s.illness : 0))] || null;
  const illnessLabel = s => illnessStage(s)?.label || null;
  // How he fell ill and what care he is under, saved additively as s.sick. An old save (or a hand-built
  // state) with an illness but no record starts its clock now, cause unknown, no care.
  const CAUSES = ["raw food", "spoiled food", "dirty water", "venom", "exposure", "unknown"];
  const emptySick = () => ({ since: null, cause: null, careUntil: 0, changed: 0, lastVomit: -99 });
  function cleanSick(v, time, illness) {
    const t = Number.isInteger(time) && time > 0 ? time : 0, ill = Number.isInteger(illness) ? illness : 0;
    if (!ill) return emptySick();
    return { since: Number.isInteger(v?.since) ? Math.max(0, Math.min(v.since, t)) : t,
      cause: CAUSES.includes(v?.cause) ? v.cause : "unknown",
      careUntil: Number.isInteger(v?.careUntil) ? Math.max(0, Math.min(v.careUntil, t + 72)) : 0,
      changed: Number.isInteger(v?.changed) ? Math.max(0, Math.min(v.changed, t)) : t,
      lastVomit: Number.isInteger(v?.lastVomit) ? Math.min(v.lastVomit, t) : -99 };
  }
  const MAX_DEBT = 100, OK_AT = 60, FOGGY = 2;
  const ADD = ["penalty", "haul", "maxHp", "accident", "fog"], MUL = ["tire", "cold", "sick", "heal", "learn"];
  const nowStage = (c, s) => [...c.now].reverse().find(x => s[c.need] < x.under) || null;
  const longStage = (c, s, key) => [...c.long].reverse().find(x => (s.debt?.[key] || 0) >= x.from) || null;
  // Every stage that applies to him now.
  const active = s => Object.entries(CONDITIONS).flatMap(([k, c]) => [nowStage(c, s), longStage(c, s, k)].filter(Boolean));
  function effects(s) {
    const out = { ...Object.fromEntries([...ADD.map(k => [k, 0]), ...MUL.map(k => [k, 1])]), drain: 1, rest: 1, wake: 0 };
    for (const x of active(s)) { for (const k of ADD) out[k] += x[k] || 0; for (const k of MUL) out[k] *= x[k] || 1; }
    const ill = illnessStage(s); // the symptom stage bends the same totals, once
    if (ill) { out.penalty += ill.penalty; out.fog += ill.fog; out.drain *= ill.drain; out.rest *= ill.rest; out.wake += ill.wake; }
    return out;
  }
  const labels = s => active(s).map(x => x.label);
  // A clever mind and a seasoned one hold their judgement a little longer.
  const foggy = s => effects(s).fog - ((s.char?.int ?? 3) >= 4 ? 1 : 0) - (s.time >= 24 * 8 ? 1 : 0) >= FOGGY;
  const emptyDebt = () => Object.fromEntries(Object.keys(CONDITIONS).map(k => [k, 0]));
  const cleanDebt = v => Object.fromEntries(Object.keys(CONDITIONS).map(k => [k, Number.isFinite(v?.[k]) ? Math.max(0, Math.min(MAX_DEBT, v[k])) : 0]));
  // One tick of going without, or of recovering. `rates` are the character's own multipliers (a big appetite runs up food debt faster).
  function age(s, sleeping, rates) {
    s.debt = s.debt || emptyDebt();
    for (const [k, c] of Object.entries(CONDITIONS)) {
      const level = s[c.need];
      let d = level < 20 ? c.gain.under20 * (rates?.[c.rate] || 1) : level < 35 ? c.gain.under35 * (rates?.[c.rate] || 1) : level >= OK_AT ? -c.rest.ok : 0;
      if (sleeping && c.rest.sleeping) d = -c.rest.sleeping;
      s.debt[k] = Math.max(0, Math.min(MAX_DEBT, s.debt[k] + d));
    }
  }

  // What each effect means in words, so a stage never feels random.
  const WORDS = { penalty: "worse odds and slower work", haul: "smaller hauls", maxHp: "lower top health", accident: "more accidents", fog: "clouded judgement", tire: "tires faster", cold: "feels the cold", sick: "more likely to fall ill", heal: "heals slower", learn: "learns slower", shuns: "will not choose a risky hunt himself" };
  const why = x => x ? Object.keys(WORDS).filter(k => x[k]).map(k => WORDS[k]).join(", ") : "";
  // Does a stage he is in make him avoid choosing this act on his own?
  const shuns = (s, act) => active(s).some(x => x.shuns?.includes(act)) || !!illnessStage(s)?.shuns.includes(act);
  // One row per need for the character sheet: the stage now, the long-term stage, the debt and what each does.
  const report = s => Object.entries(CONDITIONS).map(([key, c]) => {
    const now = nowStage(c, s), long = longStage(c, s, key);
    return { key, now: now?.label || null, nowWhy: why(now), long: long?.label || null, longWhy: why(long), debt: Math.round(s.debt?.[key] || 0) };
  });

  const api = { CONDITIONS, ILLNESS, CAUSES, illnessStage, illnessLabel, emptySick, cleanSick, effects, labels, foggy, emptyDebt, cleanDebt, age, report, shuns };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else globalThis.Conditions = api;
})();
