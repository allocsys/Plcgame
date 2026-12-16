// Dreams, omens, morale events and journal milestones (brainstorm 4): seeded template lines,
// bounded mood/effect results, once-only milestones, additive saves. No LLM call anywhere.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const S = require("../engine/survival.js"), D = require("../engine/dreams.js"), Mood = require("../engine/mood.js");
const Journal = require("../engine/journal.js"), Turn = require("../engine/turn.js");
const world = S.genWorld(7);
const man = (o = {}) => Object.assign(S.newGame(world), { time: 4, hunger: 90, thirst: 90, warmth: 90, energy: 90 }, o);
const tileOf = code => { for (let y = 0; y < world.rows.length; y++) for (let x = 0; x < world.rows[0].length; x++) if (world.rows[y][x] === code) return [x, y]; };
const baseCtx = { mood: 55, hunger: 80, thirst: 80, illness: 0, injury: 0, dog: "wild", season: "spring", signals: 0, intuition: 3 };
const dreamShare = (ctx, kind, n = 2000) => {
  let hits = 0;
  for (let i = 0; i < n; i++) if (D.pickDream(ctx, S.seeded(1000 + i)).kind === kind) hits++;
  return hits / n;
};

test("dream selection follows the state, seeded and repeatable", () => {
  assert.deepEqual(D.pickDream(baseCtx, S.seeded(42)), D.pickDream(baseCtx, S.seeded(42)), "same seed, same dream");
  assert.ok(dreamShare({ ...baseCtx, illness: 3 }, "fever") > 0.45, "a delirious man mostly fever-dreams");
  assert.ok(dreamShare({ ...baseCtx, illness: 1 }, "fever") > dreamShare(baseCtx, "fever") + 0.1, "even queasy bends the night");
  assert.ok(dreamShare({ ...baseCtx, hunger: 5, thirst: 10 }, "hunger") > 0.3, "starving dreams of food");
  assert.ok(dreamShare({ ...baseCtx, dog: "tamed", dogName: "Pip" }, "dog") > 0.12, "the dog gets into his dreams");
  assert.ok(dreamShare({ ...baseCtx, homesick: true }, "homesick") > 0.12, "homesick by day, homesick by night");
  assert.ok(dreamShare({ ...baseCtx, recentDiscovery: true }, "discovery") > 0.15, "a fresh find turns over in sleep");
  assert.ok(dreamShare({ ...baseCtx, mood: 15, predatorKnown: true, injury: 2 }, "nightmare") > 0.25, "low, hurt and hunted: nightmares");
  const omen = dreamShare(baseCtx, "omen");
  assert.ok(omen > 0.03 && omen < 0.18, "prophetic dreams stay occasional: " + omen);
  assert.ok(dreamShare({ ...baseCtx, season: "winter" }, "season") > dreamShare(baseCtx, "season"), "winter presses in");
  const dogDream = D.pickDream({ ...baseCtx, dog: "tamed", dogName: "Pip" }, () => 0.99);
  if (dogDream.kind === "dog") assert.match(dogDream.line, /Pip|dog/);
});

test("dream and omen effects are bounded and go through the mood tables", () => {
  for (const [kind, d] of Object.entries(D.DREAMS)) {
    assert.ok(Math.abs(d.mood) <= 6, kind + " mood bounded");
    if (d.effect) assert.ok(Mood.EFFECTS[d.effect], kind + " grants a real effect");
    if (kind !== "omen") assert.ok(d.lines.length >= 2, kind + " has template lines");
  }
  for (const [kind, d] of Object.entries(D.OMENS)) {
    assert.ok(Math.abs(d.mood) <= 4, kind + " mood bounded");
    if (d.effect) assert.ok(Mood.EFFECTS[d.effect], kind + " grants a real effect");
  }
  for (const d of Object.values(D.MILESTONES)) {
    assert.ok(d.mood > 0 && d.mood <= 10, "milestone lift bounded");
    assert.ok(Mood.EFFECTS[d.effect], "milestone grants a real effect");
  }
  // A nightmare is sore-ish and drags mood; a hopeful dream lifts it and may inspire.
  const nightmare = D.pickDream({ ...baseCtx, mood: 10, predatorKnown: true, injury: 3 }, S.seeded(7));
  assert.ok(nightmare.mood <= 6);
  let sawNightmare = false, sawHopeful = false;
  for (let i = 0; i < 500 && !(sawNightmare && sawHopeful); i++) {
    const a = D.pickDream({ ...baseCtx, mood: 10, predatorKnown: true, injury: 3 }, S.seeded(i));
    if (a.kind === "nightmare") { sawNightmare = true; assert.equal(a.mood, -6); assert.equal(a.effect, "sore"); }
    const b = D.pickDream({ ...baseCtx, mood: 90, signals: 2 }, S.seeded(i));
    if (b.kind === "hopeful") { sawHopeful = true; assert.equal(b.mood, 6); assert.ok(b.effect === null || b.effect === "inspired"); }
  }
  assert.ok(sawNightmare && sawHopeful);
});

test("a sleep dreams once a day, saved; the next day dreams again", () => {
  const g = man({ time: 0 });
  const ev = S.doAct(g, world, "sleep", () => 0.99);
  assert.equal(g.omens.dreamDay, S.dayNum(g.time), "the wake day is marked");
  assert.ok(D.DREAMS[g.omens.dreamKind], "a known dream kind is saved");
  assert.ok(ev.notes.some(n => /dream|surf|horizon|eyes|table|island/i.test(n)), "the dream reaches the log: " + ev.notes.join(" | "));
  const kind = g.omens.dreamKind, moodAfter = g.mood;
  S.doAct(g, world, "sleep", () => 0.99); // wakes the same day: no second dream
  assert.equal(g.omens.dreamKind, kind, "no second dream the same day");
  assert.equal(g.omens.dreamDay, 1);
  g.time += 24; g.energy = 20;
  S.doAct(g, world, "sleep", () => 0.99);
  assert.equal(g.omens.dreamDay, S.dayNum(g.time), "a new day, a new dream");
  assert.ok(g.mood >= 0 && g.mood <= 100 && moodAfter >= 0);
});

test("prophetic hints track the truth with intuition-bound reliability", () => {
  const truth = { weatherName: "storm", foul: true, shipIn: 1, predator: true, weatherNames: ["clear", "calm clear", "fog", "rain", "heatwave", "cold snap", "storm", "thunderstorm"] };
  const rate = intuition => {
    let hits = 0; const n = 2000;
    for (let i = 0; i < n; i++) if (D.prophecy({ ...truth, intuition }, S.seeded(5000 + i)).truthful) hits++;
    return hits / n;
  };
  assert.ok(Math.abs(rate(1) - 0.45) < 0.04, "intuition 1 is a coin toss weighted a little");
  assert.ok(Math.abs(rate(5) - 0.81) < 0.04, "intuition 5 is usually right, never certain");
  assert.ok(D.prophecyAccuracy(5) < 1 && D.prophecyAccuracy(1) >= 0.45);
  // A truthful hint claims what is true; a false one claims the opposite (or another sky).
  for (let i = 0; i < 500; i++) {
    const p = D.prophecy({ ...truth, intuition: 3 }, S.seeded(i));
    if (p.topic === "ship") assert.equal(p.claim, p.truthful);
    if (p.topic === "predator") assert.equal(p.claim, p.truthful);
    if (p.topic === "weather") assert.equal(p.claim === "storm", p.truthful);
    assert.ok(p.text.length > 20);
  }
  const fair = D.prophecy({ weatherName: "clear", foul: false, shipIn: null, predator: false, weatherNames: truth.weatherNames, intuition: 5 }, S.seeded(3));
  assert.ok(["ship", "predator", "weather"].includes(fair.topic));
});

test("omens: eligibility, true and false sail, red sky, tracks feed the predator sign", () => {
  assert.ok(D.omenKinds({ hour: 6, weather: "clear", code: "F", nearWater: true }).includes("birds"));
  assert.deepEqual(D.omenKinds({ hour: 20, weather: "clear", code: "F", nearWater: true }), [], "no omens in the deep night");
  assert.ok(!D.omenKinds({ hour: 6, weather: "fog", code: "S", nearWater: true }).includes("sail"), "fog hides any sail");
  const sailCtx = { hour: 6, weather: "clear", code: "S", nearWater: true, signKnown: true, shipSoon: true };
  let trueSail = null, falseSail = null, tracks = null, knownTracks = null, redFoul = null;
  for (let i = 0; i < 2000 && !(trueSail && falseSail && tracks && knownTracks && redFoul); i++) {
    const a = D.pickOmen(sailCtx, S.seeded(i)); if (a.kind === "sail") trueSail = a;
    const b = D.pickOmen({ ...sailCtx, shipSoon: false }, S.seeded(i)); if (b.kind === "sail") falseSail = b;
    const c = D.pickOmen({ hour: 6, weather: "storm", code: "F", nearWater: false, signKnown: false }, S.seeded(i)); if (c?.kind === "tracks") tracks = c;
    const d = D.pickOmen({ hour: 6, weather: "storm", code: "F", nearWater: false, signKnown: true }, S.seeded(i)); if (d?.kind === "tracks") knownTracks = d;
    const e = D.pickOmen({ hour: 14, weather: "clear", code: "R", nearWater: false, tomorrowFoul: true }, S.seeded(i)); if (e?.kind === "redSky") redFoul = e;
  }
  assert.ok(trueSail && trueSail.mood > 0 && trueSail.effect === "hopeful", "a true sail lifts him");
  assert.ok(falseSail && falseSail.mood < 0 && !falseSail.effect, "a false glimpse costs mood, nothing more");
  assert.ok(tracks && tracks.sign === true, "strange tracks set the one predator sign");
  assert.ok(knownTracks && knownTracks.sign === false, "known sign is not duplicated, only warned of");
  assert.ok(redFoul && redFoul.mood < 0 && redFoul.sky === true, "a red sky before foul weather warns and sharpens the forecast");
});

test("omens in play are rare, days apart, and a sky omen sharpens the forecast", () => {
  const g = man({ time: 24 + 2 });
  const [fx, fy] = tileOf("F"); g.x = fx; g.y = fy;
  const omenDays = [];
  for (let i = 0; i < 24 * 40 && !g.over; i++) {
    const before = g.omens.omenDay;
    Object.assign(g, { hunger: 95, thirst: 95, warmth: 95, energy: 95, hp: g.max, injury: 0, illness: 0 });
    S.tick(g, "work", () => 0.99, world);
    if (g.omens.omenDay !== before) omenDays.push(g.omens.omenDay);
  }
  assert.ok(omenDays.length >= 1, "an omen shows over forty days");
  for (let i = 1; i < omenDays.length; i++) assert.ok(omenDays[i] - omenDays[i - 1] >= 3, "omens stay days apart");
  const plain = man({ time: 24 * 5 + 4 }), edged = man({ time: 24 * 5 + 4, omens: { ...D.emptyOmens(), skyUntil: 24 * 5 + 20 } });
  assert.ok(Math.abs(S.forecast(edged).accuracy - Math.min(0.95, S.forecast(plain).accuracy + 0.1)) < 1e-9, "sky edge is +0.1 accuracy");
  const stale = man({ time: 24 * 5 + 4, omens: { ...D.emptyOmens(), skyUntil: 24 * 5 } });
  assert.equal(S.forecast(stale).accuracy, S.forecast(plain).accuracy, "a run-out edge does nothing");
});

test("milestones: once only, from the act that earns them", () => {
  const g = man({ inv: { ...man().inv, wood: 10 } });
  const ev = S.doAct(g, world, "fire", () => 0.1);
  assert.ok(ev.ok && S.hasMilestone(g, "fire"), "first fire marked");
  assert.ok(ev.notes.some(n => n.startsWith("Milestone:")), "and announced");
  assert.equal(D.award(g, "fire", 9), null, "never twice");
  assert.equal(g.milestones.filter(m => m.kind === "fire").length, 1);
  const [gx, gy] = tileOf("G");
  const hut = man({ x: gx, y: gy, shelters: [gx + "," + gy], inv: { ...man().inv, wood: 6, leaves: 4, hides: 1 } });
  assert.ok(S.doAct(hut, world, "hut", () => 0.99).ok && S.hasMilestone(hut, "hut"), "first hut marked");
  const [rx, ry] = tileOf("R");
  const sig = man({ x: rx, y: ry, inv: { ...man().inv, wood: 10 } });
  const sev = S.doAct(sig, world, "signal", () => 0.99);
  assert.ok(sev.ok && S.hasMilestone(sig, "signal"), "first signal marked, ship or no ship (day 1 has none)");
  assert.equal(sig.signalDays.length, 0);
  const part = man({ x: gx, y: gy, benches: [[gx, gy]], inv: { ...man().inv, planks: 2, rope: 1, wood: 2 } });
  assert.ok(S.doAct(part, world, "make", () => 0.99, { item: "raftpart" }).ok && S.hasMilestone(part, "raftpart"), "first raft part marked");
  const dog = man();
  dog.dog = { ...S.emptyDog(world.seed), state: "taming", trust: 89, seen: true, x: dog.x, y: dog.y, hunger: 50 };
  S.stock(dog, "meat", 1);
  assert.ok(S.doAct(dog, world, "feed", () => 0.99).ok && S.dogTamed(dog) && S.hasMilestone(dog, "dog"), "the dog won over is marked");
});

test("milestones: a place found, day thresholds and the first winter day", () => {
  const site = S.sites(world)[0], g = man({ x: site.x, y: site.y, time: 30 });
  const events = [];
  S.discover(g, events, world);
  assert.ok(S.hasMilestone(g, "site") && events.some(e => e.notes.some(n => n.startsWith("Milestone:"))), "first place found marked in the find event");
  const again = []; S.discover(g, again, world);
  assert.equal(g.milestones.filter(m => m.kind === "site").length, 1, "once only");
  const week = man({ time: 24 * 6 - 1 });
  const notes = S.tick(week, "work", () => 0.99, world);
  assert.ok(S.hasMilestone(week, "day7") && notes.some(n => n.includes("a week")), "day 7 lands in the tick");
  assert.equal(S.milestoneList(week).find(m => m.kind === "day7").day, 7, "stamped with its day");
  assert.ok(!S.tick(week, "work", () => 0.99, world).some(n => n.includes("a week")), "and not again");
  const winter = man({ time: 24 * 90 - 1 });
  const wnotes = S.tick(winter, "work", () => 0.99, world);
  assert.ok(S.hasMilestone(winter, "winter") && wnotes.some(n => n.includes("winter")), "first winter day marked");
  assert.equal(S.milestoneList(winter).find(m => m.kind === "winter").day, 91);
  const hundred = man({ time: 24 * 99 - 1 });
  S.tick(hundred, "work", () => 0.99, world);
  assert.ok(S.hasMilestone(hundred, "day100") && S.hasMilestone(hundred, "day30"), "thresholds stack when crossed together");
  // Standing facts alone award nothing: an inherited hut is not his first.
  const heir = man({ time: 30, shelters: ["1,1"], huts: ["1,1"] });
  S.tick(heir, "work", () => 0.99, world);
  assert.ok(!S.hasMilestone(heir, "hut") && !S.hasMilestone(heir, "shelter"), "inherited structures are not firsts");
});

test("journal and sheet list milestones with day stamps and next hints", () => {
  const T = Turn.fresh(7);
  T.g.milestones = [{ kind: "fire", day: 1 }, { kind: "day7", day: 7 }];
  T.g.omens = { dreamDay: 7, dreamKind: "hopeful", omenDay: 6, omenKind: "birds", skyUntil: 0 };
  const texts = list => list.flatMap(b => b.rows ? b.rows.flat() : b.items || [b.text]);
  const journal = texts(Journal.journal(T));
  assert.ok(journal.includes("Milestones"));
  assert.ok(journal.some(t => t === "Day 1 — First fire lit") && journal.some(t => t === "Day 7 — Survived a week"));
  assert.ok(journal.some(t => t.startsWith("Still ahead:")), "next hints show");
  assert.ok(journal.some(t => t.includes("Last dream (day 7): a hopeful dream")), "the last dream is remembered");
  assert.ok(journal.some(t => t.includes("Last omen (day 6): a flock of birds")), "and the last omen");
  const sheet = texts(Journal.sheet(T).flatMap(p => p.blocks));
  assert.ok(sheet.includes("Milestones") && sheet.includes("First fire lit") && sheet.includes("day 7"));
  assert.ok(sheet.some(t => t.startsWith("Still ahead:")));
  const status = S.statusText(T.g, T.world);
  assert.ok(status.includes("Milestones marked:") && status.includes("first fire lit (day 1)"), "AI status carries them");
  const fresh = texts(Journal.journal(Turn.fresh(7)));
  assert.ok(fresh.includes("Milestones") && fresh.some(t => t.startsWith("Still ahead:")), "a fresh journal still shows the road ahead");
});

test("saves: milestones and omens round-trip; an old save backfills silently; corrupt fields are cleaned", () => {
  const g = man({ time: 24 * 10 + 4, milestones: [{ kind: "fire", day: 1 }, { kind: "day7", day: 7 }],
    omens: { dreamDay: 10, dreamKind: "dog", omenDay: 9, omenKind: "sail", skyUntil: 24 * 10 + 20 } });
  const back = S.cleanState(JSON.parse(JSON.stringify(g)), world);
  assert.deepEqual(back.milestones, g.milestones);
  assert.deepEqual(back.omens, g.omens);
  // A save from before milestones: what the standing state proves is marked, thresholds at
  // their own day, with no mood lift and no log line (cleanState is silent by construction).
  const old = S.cleanState({ time: 24 * 40 + 4, mood: 55, shelters: ["1,1"], huts: ["1,1"], signalDays: [3], inv: { raftpart: 1 } }, world);
  const kinds = Object.fromEntries(old.milestones.map(m => [m.kind, m.day]));
  assert.equal(kinds.day7, 7); assert.equal(kinds.day30, 30);
  assert.equal(kinds.shelter, 41); assert.equal(kinds.hut, 41); assert.equal(kinds.signal, 41); assert.equal(kinds.raftpart, 41);
  assert.ok(!kinds.day100 && !kinds.winter && !kinds.dog && !kinds.site, "unproven firsts stay unmarked");
  assert.equal(old.mood, 55, "backfill lifts no mood");
  assert.deepEqual(old.omens, D.emptyOmens(), "an old save has seen no omen");
  const bare = S.cleanState({ time: 50 }, world);
  assert.deepEqual(bare.milestones, [], "a young old save marks nothing");
  const corrupt = S.cleanState({ time: 24 * 5, milestones: [{ kind: "fire", day: 3 }, { kind: "fire", day: 2 }, { kind: "nope", day: 1 }, { kind: "day7", day: 999 }, { kind: "hut", day: "x" }, null],
    omens: { dreamDay: 999, dreamKind: "aliens", omenDay: -2, omenKind: "birds", skyUntil: 999999 } }, world);
  assert.deepEqual(corrupt.milestones, [{ kind: "fire", day: 2 }, { kind: "day7", day: 6 }], "deduped, earliest wins, future clamped");
  assert.equal(corrupt.omens.dreamDay, 6); assert.equal(corrupt.omens.dreamKind, null);
  assert.equal(corrupt.omens.omenDay, 0); assert.equal(corrupt.omens.omenKind, "birds");
  assert.ok(corrupt.omens.skyUntil <= corrupt.time + 48, "sky edge clamped");
});
