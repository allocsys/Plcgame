let __api;
// Mood, buffs and debuffs. This sits beside conditions.js, not on top of it: conditions are what going
// without does to the body (stages and debt), mood is how the castaway is bearing up, and effects are the
// named, timed states events leave him in. survival.js feeds in the facts only it knows (weather, cover,
// discoveries) as a plain context; everything here is data and arithmetic, no DOM, no rolls.
// One modifiers table drives every mechanical effect, for bands and effects alike:
//   odds  added to an act's chance (and to boar fight/flee)     pace  multiplies work time (>1 is slower)
//   drain multiplies hunger/thirst/energy drain while awake   rest  multiplies sleep energy
//   wake  added to the chance a sleeper wakes to a predator    xp    multiplies skill gain
// Totals are clamped (BOUNDS), so no pile of good or bad luck can bend the game far. All numbers are
// starting values, to be tuned by play.
(function () {
  "use strict";
  const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n));
  const START = 55, DRIFT = 0.4; // mood 0..100; each tick it moves at most DRIFT toward its target, never jittering
  const MAX_ACTIVE = 6, MEAL_MEMORY = 72, MAX_MEALS = 8; // recent meals are remembered for three days
  const BOUNDS = { odds: [-0.08, 0.08], pace: [0.85, 1.2], drain: [0.8, 1.25], rest: [0.7, 1.25], wake: [-0.15, 0.15], xp: [0.7, 1.3] };
  const KEYS = Object.keys(BOUNDS), MUL = ["pace", "drain", "rest", "xp"];

  // Bands, low to high: `under` is where the band ends. The middle band is neutral, so a new castaway
  // (and every old save) starts exactly as the game played before mood existed.
  const BANDS = [
    { kind: "despairing", under: 20, icon: "frown", fx: { odds: -0.04, pace: 1.1, drain: 1.08, rest: 0.9, wake: -0.08, xp: 0.85 } },
    { kind: "low", under: 40, icon: "frown", fx: { odds: -0.02, pace: 1.05, drain: 1.04, rest: 0.95, wake: -0.04, xp: 0.95 } },
    { kind: "steady", under: 60, icon: "mood", fx: {} },
    { kind: "hopeful", under: 80, icon: "smile", fx: { odds: 0.02, pace: 0.97, drain: 0.97, rest: 1.03, wake: 0.03, xp: 1.05 } },
    { kind: "elated", under: 101, icon: "smile", fx: { odds: 0.035, pace: 0.94, drain: 0.94, rest: 1.06, wake: 0.05, xp: 1.1 } }
  ];
  const moodOf = s => Number.isFinite(s?.mood) ? clamp(s.mood, 0, 100) : START;
  const band = s => BANDS.find(b => moodOf(s) < b.under) || BANDS.at(-1);

  // Named effects. dur is in ticks; opposite cancels/replaces; mood is what the effect does to the mood
  // target while it lasts; avoid lists acts he will not choose for himself (a typed order still goes ahead,
  // as with conditions' shuns). `gain`/`end` are the log lines; why is the character-sheet wording.
  const EFFECTS = {
    wellFed: { label: "well-fed", icon: "food", good: true, dur: 24, mood: 3, fx: { odds: 0.02, pace: 0.97, drain: 0.9, rest: 1.05, xp: 1.05 },
      why: "a varied, cooked meal: better odds, quicker work, slower hunger", gain: "A proper meal leaves you well-fed.", end: "The well-fed feeling fades." },
    rested: { label: "rested", icon: "bed", good: true, dur: 24, opposite: "sore", mood: 3, fx: { odds: 0.02, pace: 0.96, drain: 0.95, wake: 0.05, xp: 1.1 },
      why: "a good sleep under cover: better odds, quicker work, learns faster", gain: "You wake rested.", end: "The rested feeling wears off." },
    inspired: { label: "inspired", icon: "spark", good: true, dur: 48, opposite: "homesick", mood: 6, fx: { odds: 0.03, pace: 0.96, xp: 1.15 },
      why: "a discovery or a lesson mastered: better odds, quicker work, learns much faster", gain: "The find leaves you inspired.", end: "The inspiration fades." },
    hopeful: { label: "hopeful", icon: "signal", good: true, dur: 72, opposite: "lonely", mood: 6, fx: { odds: 0.02, pace: 0.97, drain: 0.95, rest: 1.05, wake: 0.05 },
      why: "a signal seen or a raft built: better odds, slower drain, better rest, wakes easier", gain: "Hope of rescue steadies you.", end: "The hope of rescue fades." },
    warmed: { label: "warmed", icon: "flame", good: true, dur: 12, opposite: "chilled", mood: 2, fx: { odds: 0.01, pace: 0.98, rest: 1.05, wake: 0.02 },
      why: "time by the fire: a little quicker, better rest", gain: "The fire warms you through.", end: "The warmth from the fire fades." },
    homesick: { label: "homesick", icon: "home", good: false, dur: 48, opposite: "inspired", mood: -6, fx: { odds: -0.02, pace: 1.05, rest: 0.9, xp: 0.9 },
      why: "raw monotony or a storm night in the open: worse odds, slower work, poor rest", gain: "Homesickness settles over you.", end: "The homesickness lifts." },
    chilled: { label: "chilled", icon: "snow", good: false, dur: 12, opposite: "warmed", mood: -4, fx: { odds: -0.02, pace: 1.06, drain: 1.05, rest: 0.9 },
      why: "cold and wet through: worse odds, slower work, tires faster", gain: "The cold gets into your bones: you are chilled.", end: "You shake off the chill." },
    // The body's fever numbers live once, in conditions.js ILLNESS; this effect is only how it
    // weighs on him (mood pull, and he will not choose a hunt while it burns).
    feverish: { label: "feverish", icon: "heat", good: false, dur: 24, mood: -5, avoid: ["hunt"], fx: {},
      why: "illness burning: it weighs on his spirits and he will not choose a hunt (the body's toll is in the illness stage)", gain: "You feel feverish.", end: "The fever breaks." },
    sore: { label: "sore", icon: "bandage", good: false, dur: 24, opposite: "rested", mood: -3, avoid: ["hunt"], fx: { odds: -0.02, pace: 1.07, drain: 1.03, rest: 0.95, wake: -0.03 },
      why: "hurt or a night on bare ground: worse odds, slower work, will not choose a hunt", gain: "You are sore all over.", end: "The soreness eases." },
    remembered: { label: "remembered", icon: "spark", good: true, dur: 48, opposite: "lonely", mood: 4, fx: { odds: 0.02, xp: 1.1 },
      why: "respects paid at a predecessor's grave: better odds, learns faster, and the loneliness lifts", gain: "You carry their lesson with you: remembered.", end: "The remembered lesson settles into habit." },
    lonely: { label: "lonely", icon: "person", good: false, dur: 24, opposite: "hopeful", mood: -5, fx: { odds: -0.01, pace: 1.04, rest: 0.9, xp: 0.9 },
      why: "days alone with nothing to hope for: slower work, poor rest, learns slower", gain: "The loneliness of the island weighs on you.", end: "The loneliness eases for now." }
  };
  const active = s => (Array.isArray(s?.effects) ? s.effects : []).filter(e => e && EFFECTS[e.kind] && e.until > (s.time || 0));
  const has = (s, kind) => active(s).some(e => e.kind === kind);
  const avoids = (s, act) => active(s).some(e => EFFECTS[e.kind].avoid?.includes(act));

  // The one modifiers table, summed: band first, then each active effect, clamped to BOUNDS.
  function modifiers(s) {
    const out = Object.fromEntries(KEYS.map(k => [k, MUL.includes(k) ? 1 : 0]));
    for (const fx of [band(s).fx, ...active(s).map(e => EFFECTS[e.kind].fx)])
      for (const k of KEYS) if (fx[k] != null) out[k] = MUL.includes(k) ? out[k] * fx[k] : out[k] + fx[k];
    for (const k of KEYS) out[k] = clamp(out[k], BOUNDS[k][0], BOUNDS[k][1]);
    return out;
  }

  // Grant an effect: the same kind refreshes to its full duration, its opposite is cancelled, and at most
  // MAX_ACTIVE run at once (a new one pushes out whichever had least time left). Returns log notes: the
  // gain line only when it is new, so refreshing never spams the log.
  function grant(s, kind, dur) {
    const d = EFFECTS[kind];
    if (!d) return [];
    const until = (s.time || 0) + (dur || d.dur), had = has(s, kind);
    let list = active(s).filter(e => e.kind !== kind && e.kind !== d.opposite && EFFECTS[e.kind].opposite !== kind); // opposites never sit together, whichever was granted last
    if (list.length >= MAX_ACTIVE) list = list.sort((a, b) => b.until - a.until).slice(0, MAX_ACTIVE - 1);
    s.effects = [...list, { kind, until }].sort((a, b) => a.until - b.until);
    return had ? [] : [d.gain];
  }
  // Drop effects whose time is up. Returns their expiry notes for the log.
  function expire(s) {
    const list = Array.isArray(s.effects) ? s.effects : [], gone = list.filter(e => e && EFFECTS[e.kind] && e.until <= (s.time || 0));
    if (gone.length || list.length !== active(s).length) s.effects = active(s);
    return gone.map(e => EFFECTS[e.kind].end);
  }

  // Recent meals: [{ kind, at }], oldest first, remembered MEAL_MEMORY ticks. Variety is distinct kinds.
  const meals = s => (Array.isArray(s?.meals) ? s.meals : []).filter(m => m && typeof m.kind === "string" && (s.time || 0) - m.at <= MEAL_MEMORY);
  const variety = s => new Set(meals(s).map(m => m.kind)).size;
  function ate(s, kind, wellFed) {
    s.meals = [...meals(s), { kind, at: s.time || 0 }].slice(-MAX_MEALS);
    const recent = meals(s), kinds = new Set(recent.map(m => m.kind)), notes = [];
    // A combined-ingredient meal well-feds him on its own, for as long as its recipe says
    // (items.js eat.wellFed, handed in as `wellFed`); otherwise a varied table, or cooked/dried
    // food after something else, is a proper meal.
    if (wellFed) notes.push(...grant(s, "wellFed", wellFed));
    else if (kinds.size >= 3 || (["cooked", "dried", "stew", "soup", "trailmix", "jam"].includes(kind) && kinds.size >= 2)) notes.push(...grant(s, "wellFed"));
    // A long stretch of nothing but raw food (or one food) is monotony enough to make him homesick.
    const rawOnly = recent.length >= 4 && recent.every(m => ["fish", "meat", "crab", "eggs"].includes(m.kind));
    const sameOnly = recent.length >= 5 && kinds.size === 1;
    if (rawOnly || sameOnly) notes.push(...grant(s, "homesick"));
    return notes;
  }

  // Where mood is heading, and why: { target, drivers: [{ label, delta }] } with only the drivers that
  // count right now, biggest first. ctx carries what survival.js knows: weather code, cover, discoveries
  // (sites and camps found), signal progress, last rest quality, and grit (willpower damps the bad news).
  const SKY = { calm: 8, clear: 4, overcast: 0, fog: -6, drizzle: -3, rain: -5, heat: -6, cold: -5, storm: -10, thunder: -11 };
  function target(s, ctx = {}) {
    const drivers = [], add = (label, delta) => { if (delta) drivers.push({ label, delta: Math.round(delta * 10) / 10 }) };
    const recent = meals(s), kinds = new Set(recent.map(m => m.kind));
    if (recent.length) {
      add(kinds.size >= 4 ? "varied food" : kinds.size === 3 ? "some variety in food" : kinds.size === 2 ? "a little variety in food" : "the same food over and over",
        kinds.size >= 4 ? 9 : kinds.size === 3 ? 6 : kinds.size === 2 ? 2 : -6);
      if (recent.some(m => ["cooked", "dried", "stew", "soup", "trailmix", "jam"].includes(m.kind))) add("cooked or dried food", 3);
      else if (recent.every(m => ["fish", "meat", "crab", "eggs"].includes(m.kind))) add("nothing but raw food", -4);
    }
    add(ctx.hut ? "a proper hut" : ctx.sheltered ? "a roof over his head" : ctx.bed ? "a bed of leaves" : "no cover", ctx.hut ? 10 : ctx.sheltered ? 6 : ctx.bed ? 4 : -3);
    if (ctx.bed && ctx.sheltered) add(ctx.hut ? "a bed in the hut" : "a bed under cover", 3);
    if (ctx.fire) add("a fire burning", 4);
    const sky = SKY[ctx.weather] || 0;
    add("the weather (" + (ctx.weather || "clear") + ")", sky < 0 && ctx.hut ? sky / 4 : sky < 0 && ctx.sheltered ? sky / 2 : sky); // hut walls shut the weather further out
    if (s.injury) add("injury", -6 * s.injury);
    if (s.illness) add("illness", -7 * s.illness);
    if (ctx.discoveries) add("places found", Math.min(9, 3 * ctx.discoveries));
    if (ctx.signals) add("signals seen (" + ctx.signals + ")", Math.min(12, 6 * ctx.signals));
    if (ctx.raft) add(ctx.raft >= 1 ? "a raft ready on the shore" : "a raft taking shape", Math.round(8 * Math.min(1, ctx.raft)));
    const day = Math.floor((s.time || 0) / 24) + 1, party = Number.isFinite(ctx.party) ? ctx.party : 1;
    const alone = ctx.dog || party > 1 ? 0 : Math.min(12, Math.max(0, day - 2) * 1.5);
    if (alone) add("days alone", has(s, "hopeful") || has(s, "inspired") ? -alone / 2 : -alone);
    if (ctx.dog) add("company (" + (ctx.dogName || "the dog") + ")", 8); // a companion at his heels: no days-alone drag, and a lift of its own
    // Morale in a party (plan.md M1, pairs with C3): company, bond, grievance,
    // losses, shared meals and the leader's perceived conduct. All ctx-driven
    // and absent for a lone hero, whose mood reads exactly as before.
    if (party > 1) {
      add("company", 6);
      if (Number.isFinite(ctx.bond)) add(ctx.bond >= 50 ? "trust in the party" : "a strained party", clamp((ctx.bond - 50) / 5, -10, 10));
      if (ctx.grievance) add("grievances held", -Math.min(10, ctx.grievance / 4));
      if (ctx.sharedMeal) add("meals shared", 4);
      if (Number.isFinite(ctx.conduct)) add(ctx.conduct >= 50 ? "a fair leader" : "an unfair leader", clamp((ctx.conduct - 50) / 10, -5, 5));
      const traits = s.char?.traits || [];
      if (traits.includes("loyal")) add("loyalty", 2);
      if (traits.includes("wary")) add("wariness", -2);
      if (traits.includes("proud") && ctx.grievance > 15) add("wounded pride", -3);
    }
    if (ctx.losses) add("companions lost", -Math.min(16, 8 * ctx.losses));
    if (Number.isFinite(ctx.restQ)) add(ctx.restQ >= 1 ? "a good last rest" : ctx.restQ >= 0.75 ? "a fair last rest" : "a rough last rest", ctx.restQ >= 1 ? 6 : ctx.restQ >= 0.75 ? 2 : -6);
    for (const [k, label] of [["hunger", "hunger"], ["thirst", "thirst"], ["warmth", "the cold"], ["energy", "tiredness"]])
      if (Number.isFinite(s[k])) add(label, s[k] < 20 ? -6 : s[k] < 35 ? -3 : 0);
    for (const e of active(s)) add(EFFECTS[e.kind].label, EFFECTS[e.kind].mood);
    const grit = Number.isFinite(ctx.grit) ? clamp(ctx.grit, 0.5, 1.5) : 1;
    const total = 50 + drivers.reduce((n, d) => n + (d.delta < 0 ? d.delta * grit : d.delta), 0);
    return { target: clamp(total, 0, 100), drivers: drivers.sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta)) };
  }
  // One tick of mood: drift toward the target, expire effects, and let the standing facts grant their
  // effects (chilled when cold and wet through, feverish while illness burns, lonely on later mornings
  // when his spirits are already low and there is nothing to hope for). Returns log notes (gains and expiries only, never the drift itself).
  function age(s, ctx = {}) {
    const notes = expire(s), t = target(s, ctx).target, now = moodOf(s);
    s.mood = clamp(now + clamp(t - now, -DRIFT, DRIFT), 0, 100);
    if ((s.warmth < 20 || (s.wet >= 60 && ["cold", "rain", "storm", "thunder", "fog"].includes(ctx.weather))) && !ctx.fire) notes.push(...grant(s, "chilled"));
    if (s.illness >= 2) notes.push(...grant(s, "feverish", 6)); // refreshed while it burns, gone soon after it breaks
    const day = Math.floor((s.time || 0) / 24) + 1;
    if ((s.time || 0) % 24 === 0 && day >= 4 && moodOf(s) < 60 && !ctx.dog && !(ctx.party > 1) && !has(s, "hopeful") && !has(s, "inspired")) notes.push(...grant(s, "lonely")); // a settled, hopeful camp is spared; so is a man with a dog or a party
    return notes;
  }

  // Saved state, validated. Additive fields only: an old save has no mood, effects or meals and starts
  // steady with none, so no SAVE_V bump. Effects already run out, unknown kinds and opposites together
  // (the later expiry wins) are dropped; meals are capped and aged out.
  const cleanMood = v => Number.isFinite(v) ? clamp(v, 0, 100) : START;
  function cleanEffects(v, time) {
    const seen = new Map();
    for (const e of Array.isArray(v) ? v : []) {
      if (!e || !EFFECTS[e.kind] || !Number.isInteger(e.until) || e.until <= time) continue;
      const until = Math.min(e.until, time + EFFECTS[e.kind].dur);
      if (!seen.has(e.kind) || seen.get(e.kind) < until) seen.set(e.kind, until);
    }
    for (const [kind, until] of [...seen]) {
      const opp = EFFECTS[kind].opposite;
      if (opp && seen.has(opp) && seen.get(opp) >= until) seen.delete(kind);
    }
    return [...seen].map(([kind, until]) => ({ kind, until })).sort((a, b) => b.until - a.until).slice(0, MAX_ACTIVE).sort((a, b) => a.until - b.until);
  }
  const cleanMeals = (v, time, foods) => (Array.isArray(v) ? v : [])
    .filter(m => m && foods.includes(m.kind) && Number.isInteger(m.at) && m.at <= time && time - m.at <= MEAL_MEMORY)
    .map(m => ({ kind: m.kind, at: Math.max(0, m.at) })).slice(-MAX_MEALS);
  // Rows for the character sheet and status text: label, time left, what it does.
  // Morale effects beyond the modifiers table (M1): refusal chance and
  // willingness to follow, read by persuasion/planner; work speed is
  // modifiers().pace, fights are bond.js fightChance with this mood.
  const refusalChance = s => clamp((45 - moodOf(s)) / 150, 0, 0.35);
  const followWillingness = s => clamp(0.35 + moodOf(s) / 150, 0, 1);
  const report = s => active(s).map(e => ({ kind: e.kind, label: EFFECTS[e.kind].label, icon: EFFECTS[e.kind].icon, good: EFFECTS[e.kind].good, left: e.until - (s.time || 0), why: EFFECTS[e.kind].why }));
  const labels = s => report(s).map(r => r.label);

  const api = { START, DRIFT, MAX_ACTIVE, MEAL_MEMORY, BOUNDS, BANDS, EFFECTS, moodOf, band, active, has, avoids, modifiers, grant, expire, meals, variety, ate, target, age, cleanMood, cleanEffects, cleanMeals, report, labels, refusalChance, followWillingness };
  __api = api;
})();
export default __api;
