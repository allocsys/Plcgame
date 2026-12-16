// Dreams, omens and morale milestones (brainstorm 4). Pure data and selection, beside mood.js:
// survival.js feeds in the facts only it knows (the true tomorrow, ship days, predator sign, what
// stands in camp) as a plain context, and applies the mood/effect results through mood.js. Every
// line is a local template, like turn.js FLAVOUR: no LLM call is ever made for a dream or an omen.
// All numbers are starting values, to be tuned by play.
(function () {
  "use strict";
  const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n));
  const isInt = Number.isInteger;

  // ---- Milestones: firsts and thresholds, each marked once in s.milestones [{ kind, day }] ----
  // label is the journal wording, hint is what the journal shows while it is still ahead, line is
  // the log line when it lands. mood is a direct lift (bounded, then mood drifts as usual);
  // effect/effectDur go through Mood.grant, so opposites and the active cap still apply.
  const MILESTONES = {
    fire:     { label: "First fire lit", hint: "Light your first campfire", mood: 5, effect: "inspired", effectDur: 24,
      line: "Milestone: your first fire catches and holds. The island feels less empty with a hearth in it." },
    shelter:  { label: "First shelter raised", hint: "Build your first shelter", mood: 5, effect: "inspired", effectDur: 24,
      line: "Milestone: a roof of your own making. Rain can do its worst up there now." },
    hut:      { label: "First hut built", hint: "Upgrade a shelter to a hut", mood: 8, effect: "inspired", effectDur: 48,
      line: "Milestone: walls, a hide door, a proper roof. This is a home now, however rough." },
    dog:      { label: "The dog won over", hint: "Win the wild dog's trust", mood: 8, effect: "hopeful", effectDur: 48,
      line: "Milestone: you are not alone on the island any more." },
    site:     { label: "First place found", hint: "Find a place the island hides", mood: 6, effect: "inspired", effectDur: 48,
      line: "Milestone: the island has secrets, and you have found the first of them." },
    signal:   { label: "First signal lit", hint: "Light a signal fire on the rocks", mood: 8, effect: "hopeful", effectDur: 72,
      line: "Milestone: your first signal smoke climbs over the island. Someone might see." },
    raftpart: { label: "First raft part made", hint: "Make a raft part at a workbench", mood: 6, effect: "inspired", effectDur: 48,
      line: "Milestone: the first piece of a way off the island, made by your own hands." },
    raft:     { label: "Raft assembled", hint: "Assemble a raft on the shore", mood: 8, effect: "hopeful", effectDur: 72,
      line: "Milestone: she floats, or will. A way home waits on the shore." },
    day7:     { label: "Survived a week", hint: "Survive to day 7", mood: 6, effect: "inspired", effectDur: 24,
      line: "Milestone: a week on the island, and still standing. You mark it in the journal." },
    day30:    { label: "Survived a month", hint: "Survive to day 30", mood: 8, effect: "inspired", effectDur: 48,
      line: "Milestone: a month cast away. The island is becoming a place you know." },
    day100:   { label: "Survived a hundred days", hint: "Survive to day 100", mood: 10, effect: "hopeful", effectDur: 72,
      line: "Milestone: a hundred days. Whatever comes next, you have outlasted the island's worst." },
    winter:   { label: "First winter day", hint: "See the first day of winter", mood: 4, effect: "inspired", effectDur: 24,
      line: "Milestone: winter is here, and you are still here to meet it. Stores and firewood will tell." }
  };
  const MILESTONE_ORDER = Object.keys(MILESTONES);
  const hasMilestone = (s, kind) => (Array.isArray(s?.milestones) ? s.milestones : []).some(m => m && m.kind === kind);
  // Achieved milestones, oldest first, with their journal labels.
  const milestoneList = s => (Array.isArray(s?.milestones) ? s.milestones : [])
    .filter(m => m && MILESTONES[m.kind] && isInt(m.day))
    .map(m => ({ kind: m.kind, day: m.day, label: MILESTONES[m.kind].label }))
    .sort((a, b) => a.day - b.day || MILESTONE_ORDER.indexOf(a.kind) - MILESTONE_ORDER.indexOf(b.kind));
  // The next few still ahead, as journal hints.
  const nextMilestones = (s, n = 3) => MILESTONE_ORDER.filter(k => !hasMilestone(s, k)).slice(0, n)
    .map(k => ({ kind: k, label: MILESTONES[k].label, hint: MILESTONES[k].hint }));
  // Mark one milestone if it is new. Returns { kind, day, label, line, mood, effect, effectDur }
  // for the caller to apply, or null when it was already marked (once only, ever).
  function award(s, kind, day) {
    const d = MILESTONES[kind];
    if (!d || hasMilestone(s, kind)) return null;
    const at = isInt(day) && day > 0 ? day : 1;
    s.milestones = [...(Array.isArray(s.milestones) ? s.milestones : []), { kind, day: at }];
    return { kind, day: at, label: d.label, line: d.line, mood: d.mood, effect: d.effect, effectDur: d.effectDur };
  }
  // Check the standing facts (booleans survival.js reads off the state) and mark whatever is new.
  // stamps optionally overrides the day written for a kind (an old save backfilling a threshold
  // it passed long ago gets the threshold's own day, not today).
  function checkMilestones(s, facts, day, stamps = {}) {
    const out = [];
    for (const kind of MILESTONE_ORDER) if (facts && facts[kind]) {
      const r = award(s, kind, stamps[kind] ?? day);
      if (r) out.push(r);
    }
    return out;
  }
  // Saved milestones, validated: known kinds, once each (the earliest day wins), no future days.
  function cleanMilestones(v, day) {
    const seen = new Map();
    for (const m of Array.isArray(v) ? v : []) {
      if (!m || !MILESTONES[m.kind] || !isInt(m.day) || m.day < 1) continue;
      const at = Math.min(m.day, Math.max(1, day || 1));
      if (!seen.has(m.kind) || seen.get(m.kind) > at) seen.set(m.kind, at);
    }
    return [...seen].map(([kind, d]) => ({ kind, day: d }))
      .sort((a, b) => a.day - b.day || MILESTONE_ORDER.indexOf(a.kind) - MILESTONE_ORDER.indexOf(b.kind));
  }

  // ---- Dreams: one a day at most, on waking from a sleep ----
  // mood is the direct lift or drag on waking; effect (with effectChance) is granted through
  // Mood.grant; clear names an effect the dream shakes off. {dog} and {season} fill from context.
  const DREAMS = {
    quiet:     { label: "a quiet dream of surf", mood: 1, lines: [
      "You dream of surf on an empty shore and wake unhurried.",
      "You dream of rain on leaves, far away, and wake calm."] },
    hopeful:   { label: "a hopeful dream", mood: 6, effect: "inspired", effectChance: 0.5, lines: [
      "You dream of a sail growing on the horizon, and wake with your heart lifting.",
      "You dream of a harbour light and a voice calling your name, and wake determined.",
      "You dream of walking a street at home, unremarkable and wonderful, and wake smiling."] },
    nightmare: { label: "a nightmare", mood: -6, effect: "sore", effectDur: 12, lines: [
      "You dream of eyes circling in the dark, always just behind you, and wake with your heart hammering.",
      "You dream the island is sinking under black water and wake clawing at the ground.",
      "You dream of something breathing outside the shelter, patient as the tide, and wake sore and unrested."] },
    fever:     { label: "a fever dream", mood: -4, lines: [
      "Fever dreams: the trees lean in and whisper, and the surf says your name over and over.",
      "You dream in hot, broken pieces and wake wrung out, the illness still on you."] },
    hunger:    { label: "a hungry dream", mood: -3, lines: [
      "You dream of a laden table just out of reach and wake with your stomach aching.",
      "You dream of bread, of soup, of anything cooked, and wake hungrier than you slept."] },
    dog:       { label: "a dream of the dog", mood: 5, clear: "lonely", lines: [
      "You dream of {dog} running ahead of you down a beach that goes on forever, and wake glad of the company.",
      "You dream {dog} is asleep across your feet, heavy and warm, and wake less alone."] },
    season:    { label: "a dream of the season", mood: 2, lines: [
      "You dream of the island in {season}, every leaf and stone in its place, and wake knowing the ground a little better.",
      "The {season} light follows you into sleep; you dream the island is a garden someone tends."] },
    discovery: { label: "a dream of the find", mood: 5, effect: "inspired", effectChance: 0.75, lines: [
      "You dream of the place you found, its corners full of things not yet seen, and wake eager to look again.",
      "The find turns over in your sleep and shows a new side; you wake with an idea half-formed."] },
    homesick:  { label: "a homesick dream", mood: -4, lines: [
      "You dream of home so clearly you can smell it, and waking here is a small bereavement.",
      "You dream of faces at a table, laughing at something you cannot hear, and wake to the empty island."] },
    omen:      { label: "a prophetic dream", mood: 2, effect: "inspired", effectChance: 0.4, lines: [] } // its line is the prophecy itself
  };
  // How likely each dream is, given the castaway's state. ctx: mood, hunger, thirst, illness,
  // injury, dog ("tamed"/"dead"/other), season, homesick/lonely flags, recentDiscovery, signals,
  // predatorKnown, intuition. The state bends the weights hard: a feverish or starving man dreams
  // of little else, a tamed dog and a fresh find pull the other way.
  function dreamWeights(ctx = {}) {
    const mood = Number.isFinite(ctx.mood) ? ctx.mood : 55, intuition = clamp(ctx.intuition ?? 3, 1, 5);
    return {
      quiet: 18,
      hopeful: 8 + mood / 6 + 4 * (ctx.signals || 0),
      nightmare: 7 + (mood < 40 ? 11 : mood < 55 ? 4 : 0) + (ctx.predatorKnown ? 6 : 0) + 4 * (ctx.injury || 0),
      fever: ctx.illness > 0 ? 26 * ctx.illness : 0,
      hunger: (ctx.hunger < 20 ? 38 : ctx.hunger < 35 ? 17 : 2) + (ctx.thirst < 20 ? 14 : ctx.thirst < 35 ? 6 : 0),
      dog: ctx.dog === "tamed" ? 17 : ctx.dog === "dead" ? 9 : 0,
      season: ctx.season === "winter" ? 13 : 8,
      discovery: ctx.recentDiscovery ? 24 : 0,
      homesick: ctx.homesick || ctx.lonely ? 19 : ctx.dog === "tamed" ? 1 : 5,
      omen: 5 + intuition // rare: roughly one sleep in ten, a little oftener for the intuitive
    };
  }
  const pickWeighted = (weights, rng) => {
    const entries = Object.entries(weights).filter(([, w]) => w > 0);
    let roll = rng() * entries.reduce((n, [, w]) => n + w, 0);
    for (const [k, w] of entries) { roll -= w; if (roll < 0) return k; }
    return entries.at(-1)[0];
  };
  const fill = (line, ctx) => line.replace("{dog}", ctx.dogName || "the dog").replace("{season}", ctx.season || "spring");
  // One dream from the state and a seeded rng: { kind, label, line, mood, effect, effectDur, clear }.
  // effect is null when its chance roll fails. The omen dream's line is left to prophecy().
  function pickDream(ctx, rng) {
    const kind = pickWeighted(dreamWeights(ctx), rng), d = DREAMS[kind];
    const mood = kind === "season" && ["autumn", "winter"].includes(ctx.season) ? -2 : d.mood;
    const grant = d.effect && (d.effectChance == null || rng() < d.effectChance) ? d.effect : null;
    const line = d.lines.length ? fill(d.lines[Math.floor(rng() * d.lines.length) % d.lines.length], ctx) : "";
    return { kind, label: d.label, line, mood, effect: grant, effectDur: d.effectDur || null, clear: d.clear || null };
  }
  // The prophetic dream's hint. ctx carries the truth survival.js knows: tomorrow's weather
  // (weatherCode/weatherName, foul), a ship within two days (shipIn 1/2/null), predators a real
  // risk tonight, and weatherNames (the daily kinds a wrong weather hint can name). Reliability
  // rides on intuition like the forecast: about 45% at intuition 1 to about 81% at 5, never
  // certain, and a wrong hint claims the opposite (or another sky). The dream speaks in images,
  // so a false one misleads without the engine ever stating a falsehood as fact.
  const prophecyAccuracy = intuition => clamp(0.45 + 0.09 * (clamp(intuition ?? 3, 1, 5) - 1), 0.45, 0.81);
  function prophecy(ctx, rng) {
    const accuracy = prophecyAccuracy(ctx.intuition), truthful = rng() < accuracy;
    const topic = pickWeighted({ ship: ctx.shipIn ? 3 : 1, predator: ctx.predator ? 2.5 : 1, weather: ctx.foul ? 3 : 1.5 }, rng);
    if (topic === "ship") {
      const claim = truthful ? !!ctx.shipIn : !ctx.shipIn;
      return { topic, claim, truthful, accuracy, text: claim
        ? "You dream of a sail far out, white against the morning, growing as you watch. You wake looking at the horizon."
        : "You dream of an empty horizon, glassy and endless, and wake in no hurry to watch it." };
    }
    if (topic === "predator") {
      const claim = truthful ? !!ctx.predator : !ctx.predator;
      return { topic, claim, truthful, accuracy, text: claim
        ? "You dream of eyes circling just beyond the firelight, patient and hungry. You wake thinking of firewood."
        : "You dream the dark beyond the camp is empty and harmless, and wake easy about the night." };
    }
    const names = (ctx.weatherNames || []).filter(n => n !== ctx.weatherName);
    const claimed = truthful || !names.length ? ctx.weatherName : names[Math.floor(rng() * names.length) % names.length];
    return { topic, claim: claimed, truthful, accuracy, text: "You dream of tomorrow's sky: " + claimed
      + " over the island, so clear you can feel it on your skin. You wake half believing it." };
  }

  // ---- Omens awake: rare signs, a few days apart at most ----
  // mood is the direct lift or drag; sky means the sign sharpens tomorrow's forecast for a day
  // (survival.js stores skyUntil and forecast() reads it); sign means strange tracks, which feed
  // the one predator-sign state rather than duplicating it; effect goes through Mood.grant.
  const OMENS = {
    birds:  { label: "a flock of birds", mood: 2, sky: true, lines: [
      "A flock of birds crosses the island in a long ribbon, all heading the same way. You read the sky a little clearer for it.",
      "Birds burst from the trees and settle again in a pattern that means something. Tomorrow's sky feels easier to call."] },
    redSky: { label: "a red sky", mood: 3, sky: true, lines: [ // mood flips when foul weather truly follows
      "The sky burns red at the edge of the day. Sailors' warning or promise, you watch it a long while."] },
    tracks: { label: "strange tracks", mood: -2, sign: true, lines: [
      "Strange tracks cross your path, too large for anything you hunt. Whatever made them, a fire would keep it away.",
      "You find tracks circling where you walk, fresh since the dew. Something hunts here; fire is the answer."] },
    sail:   { label: "a sail on the horizon", mood: 4, effect: "hopeful", effectDur: 24, lines: [ // mood flips on a false glimpse
      "Far out, a sail shows white against the water. Real or not, your heart is up and watching."] }
  };
  // Which omens the moment allows. ctx: hour (0..23, 0 is dawn), weather code, code (tile),
  // nearWater, signKnown (predator sign already found: tracks then only warn), shipSoon (a ship
  // today or tomorrow), tomorrowFoul. Returns eligible kinds.
  function omenKinds(ctx = {}) {
    const hour = ctx.hour ?? 6, out = [];
    if (hour <= 13 && !["storm", "thunder", "fog", "rain", "drizzle"].includes(ctx.weather)) out.push("birds");
    if ((hour <= 1 || (hour >= 13 && hour <= 15)) && !["fog", "rain", "storm", "thunder"].includes(ctx.weather)) out.push("redSky");
    if (hour <= 15 && ["F", "G", "M", "H"].includes(ctx.code)) out.push("tracks");
    if (hour <= 15 && ctx.nearWater && !["fog", "storm", "thunder"].includes(ctx.weather)) out.push("sail");
    return out;
  }
  // One omen from the moment and a seeded rng, or null when nothing can show. The sail glimpse is
  // true when a ship is near and a trick of light otherwise; the red sky lifts or warns by the
  // true tomorrow. Both stay images, not facts: the mood is what they cost or give.
  function pickOmen(ctx, rng) {
    const kinds = omenKinds(ctx);
    if (!kinds.length) return null;
    const kind = pickWeighted(Object.fromEntries(kinds.map(k => [k, { birds: 3, redSky: 2, tracks: 2, sail: 2 }[k]])), rng), d = OMENS[kind];
    const line = d.lines[Math.floor(rng() * d.lines.length) % d.lines.length];
    if (kind === "sail" && !ctx.shipSoon)
      return { kind, label: d.label, mood: -3, sky: false, sign: false, effect: null, effectDur: null,
        line: "Far out, something white shows on the water — a sail? You watch until your eyes ache, and it is only light on the waves." };
    if (kind === "redSky" && ctx.tomorrowFoul)
      return { kind, label: d.label, mood: -2, sky: true, sign: false, effect: null, effectDur: null,
        line: "The sky burns red at the edge of the day, and the air feels heavy with coming weather. You read it as a warning." };
    if (kind === "tracks" && ctx.signKnown)
      return { kind, label: d.label, mood: -2, sky: false, sign: false, effect: null, effectDur: null,
        line: "Fresh tracks cross your path again, circling wide. It is still out there; a fire tonight, for certain." };
    return { kind, label: d.label, mood: d.mood, sky: !!d.sky, sign: !!d.sign, effect: d.effect || null, effectDur: d.effectDur || null, line };
  }

  // ---- Saved dream/omen state: s.omens, additive (an old save has seen no sign) ----
  // dreamDay/dreamKind and omenDay/omenKind are the last of each (the once-a-day dream gate, the
  // omen cooldown, and the journal's memory); skyUntil is when a sky omen's forecast edge runs out.
  const emptyOmens = () => ({ dreamDay: 0, dreamKind: null, omenDay: 0, omenKind: null, skyUntil: 0 });
  function cleanOmens(v, time, day) {
    const d = Math.max(1, day || 1), t = isInt(time) && time > 0 ? time : 0;
    return {
      dreamDay: isInt(v?.dreamDay) && v.dreamDay > 0 ? Math.min(v.dreamDay, d) : 0,
      dreamKind: DREAMS[v?.dreamKind] ? v.dreamKind : null,
      omenDay: isInt(v?.omenDay) && v.omenDay > 0 ? Math.min(v.omenDay, d) : 0,
      omenKind: OMENS[v?.omenKind] ? v.omenKind : null,
      skyUntil: isInt(v?.skyUntil) && v.skyUntil > t ? Math.min(v.skyUntil, t + 48) : 0
    };
  }
  const omensOf = (s, day) => cleanOmens(s?.omens, s?.time || 0, day);

  const api = { MILESTONES, MILESTONE_ORDER, hasMilestone, milestoneList, nextMilestones, award, checkMilestones, cleanMilestones,
    DREAMS, dreamWeights, pickDream, prophecy, prophecyAccuracy, OMENS, omenKinds, pickOmen, emptyOmens, cleanOmens, omensOf };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else globalThis.Dreams = api;
})();
