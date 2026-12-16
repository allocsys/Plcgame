import test from "node:test";
import assert from "node:assert/strict";
import S from "../../../engine/index.js";
import P from "../../../engine/planning/planner.js";
import T from "../../../engine/story/turn.js";
import Hud from "../../../engine/story/hud.js";
import Ch from "../../../engine/character/character.js";
import V from "../../../view/iso/isoview.js";
import Iso from "../../../view/iso/iso.js";

const world = S.genWorld(7);
const hour = (day, h) => (day - 1) * S.DAY_LEN + h;
const tileOf = code => { for (let y = 0; y < 24; y++) for (let x = 0; x < 24; x++) if (S.tile(world, x, y) === code) return [x, y]; };
const [fx, fy] = tileOf("F"), [mx, my] = tileOf("M"), [gx, gy] = tileOf("G");
const cave = S.siteOf(world, "cave");
const seq = (...v) => { let i = 0; return () => v[i++ % v.length]; };
// A castaway on day 5 with needs full and the sign already seen, so the roll itself is what is tested.
const man = (o = {}) => Object.assign(S.newGame(world, { bg: "office" }),
  { x: fx, y: fy, time: hour(5, 15), hunger: 100, thirst: 100, warmth: 100, energy: 100, predators: { sign: 3, met: true, last: null } }, o);
const predNotes = notes => notes.filter(n => /tracks|howls|Eyes|eyes in the dark|lunges|predator/.test(n));

test("risk: forest and swamp 4% a night tick, open ground 1%, shelter cuts three quarters, raw food draws them, fire blocks", () => {
  const risk = o => S.predatorRisk(man(o), world);
  assert.equal(risk({}), 0.04, "forest");
  assert.equal(risk({ x: mx, y: my }), 0.04, "swamp");
  assert.equal(risk({ x: gx, y: gy }), 0.01, "grass");
  assert.equal(risk({ shelters: [fx + "," + fy] }), 0.01, "shelter in the forest: 4% cut by 75%");
  assert.equal(risk({ x: gx, y: gy, shelters: [gx + "," + gy] }), 0.0025, "shelter on grass");
  assert.equal(risk({ x: cave.x, y: cave.y }), S.predatorRisk(man({ x: cave.x, y: cave.y, shelters: [cave.x + "," + cave.y] }), world), "the cave shelters like a built shelter");
  const raw = man(); raw.inv.meat = 1;
  assert.equal(S.predatorRisk(raw, world), 0.06, "carried raw meat raises it half again");
  const cooked = man(); cooked.inv.cooked = 2;
  assert.equal(S.predatorRisk(cooked, world), 0.04, "cooked food does not");
  assert.equal(risk({ fires: [{ x: fx, y: fy, until: hour(5, 15) + 10 }] }), 0, "a fire beside him blocks it");
  assert.equal(risk({ fires: [{ x: fx + 1, y: fy, until: hour(5, 15) + 10 }] }), 0, "a fire on the next tile blocks it too");
  assert.equal(risk({ fires: [{ x: fx, y: fy, until: hour(5, 15) }] }), 0.04, "a dead fire does not");
  assert.equal(risk({ time: hour(2, 20) }), 0, "none on day 2");
  assert.equal(risk({ time: hour(1, 20) }), 0, "none on day 1");
  let clearDay = 3; while (S.weatherOfDay(world.seed, clearDay) !== "clear") clearDay++; // weather moves predator risk too (fog up, storm down)
  assert.equal(risk({ time: hour(clearDay, 20) }), 0.04, "from day 3");
});

test("the first two nights are safe, then the sign comes once and that night nothing closes in", () => {
  const always = () => 0; // every roll that can happen, happens
  for (const day of [1, 2]) {
    const g = man({ time: hour(day, 15), predators: S.emptyPredators() });
    const notes = S.advance(g, 8, "work", always, world);
    assert.deepEqual(predNotes(notes), [], "day " + day + " night is safe");
    assert.equal(g.injury, 0); assert.equal(g.predators.sign, 0);
  }
  const g = man({ time: hour(3, 15), predators: S.emptyPredators() });
  const sign = S.advance(g, 1, "work", always, world);
  assert.equal(predNotes(sign).length, 1); assert.match(sign.join(" "), /tracks circling close.*fire would keep it away/);
  assert.equal(g.predators.sign, 3); assert.equal(g.injury, 0, "the sign is a warning, not an attack");
  assert.deepEqual(predNotes(S.advance(g, 7, "work", always, world)), [], "nothing closes in on the sign's own night");
  g.time = hour(4, 15); g.hunger = g.thirst = g.warmth = g.energy = 100;
  const contact = S.advance(g, 1, "work", always, world);
  assert.match(contact.join(" "), /Eyes shine in the dark/, "first contact comes a later night");
  assert.equal(g.predators.met, true);
  g.time = hour(5, 15);
  assert.ok(!S.advance(g, 8, "work", () => 0.999, world).some(n => /tracks circling/.test(n)), "the sign is shown once only");
});

test("an encounter resolves like a boar: flee on sneaking, fight with a spear, failure is injury and never a one-shot kill", () => {
  const night = (o, rng, mode = "work") => { const g = man(o); const notes = S.advance(g, 1, mode, rng, world); return [g, notes]; };
  const [fled, fleeNotes] = night({}, seq(0, 0.1));
  assert.match(fleeNotes.join(" "), /slip away from the predator/); assert.equal(fled.injury, 0);
  assert.ok(fled.xp.sneaking > 0, "fleeing trains sneaking");
  const [caught, caughtNotes] = night({}, seq(0, 0.99));
  assert.match(caughtNotes.join(" "), /catches you and hurts you/);
  assert.equal(caught.injury, 1); assert.equal(caught.hp, caught.max, "injury, not direct damage");
  const fighter = { tools: { spear: 20, axe: null, knife: null, line: null }, xp: { ...man().xp, fighting: Ch.xpFor(5) } };
  const [won, wonNotes] = night(fighter, seq(0, 0.1));
  assert.match(wonNotes.join(" "), /stand your ground and drive the predator off/);
  assert.equal(won.tools.spear, 19, "the spear is spent on the fight"); assert.ok(won.xp.fighting > fighter.xp.fighting, "fighting trains");
  const [lost] = night(fighter, seq(0, 0.99));
  assert.equal(lost.injury, 1); assert.equal(lost.tools.spear, 19, "win or lose");
  // Even at 1 HP a mauling does not kill outright: death only comes through wounds left to bleed.
  const [frail] = night({ hp: 1 }, seq(0, 0.99));
  assert.equal(frail.hp, 1); assert.equal(frail.injury, 1); assert.equal(frail.over, false);
});

test("a sleeper gets one chance to wake; failing it, he is mauled asleep", () => {
  const bed = { beds: [fx + "," + fy] }; // a bed keeps the cold-ground roll out of the sequence
  const [mauled, mauledNotes] = (() => { const g = man(bed); return [g, S.advance(g, 1, "sleep", seq(0, 0.99), world)]; })();
  assert.match(mauledNotes.join(" "), /mauls you before you can wake/); assert.equal(mauled.injury, 1); assert.equal(mauled.hp, mauled.max);
  const g = man(bed), notes = S.advance(g, 1, "sleep", seq(0, 0, 0), world);
  assert.match(notes.join(" "), /wake to eyes in the dark.*slip away/); assert.equal(g.injury, 0, "woken, he resolves it awake");
});

// One fresh castaway per night, eight night ticks, seeded per night: encounters, injuries and deaths over many nights.
function simNights(n, setup) {
  let encounters = 0, hurt = 0, deaths = 0;
  for (let i = 0; i < n; i++) {
    const g = man(); setup(g);
    S.advance(g, 8, g.mode || "work", S.seeded(1000 + i), world);
    if (g.predators.last !== null) encounters++;
    if (g.injury > 0) hurt++;
    if (g.over) deaths++;
  }
  return { encounters: encounters / n, hurt: hurt / n, deaths };
}

test("seeded simulations: a fire is safety, an exposed sleeper is at real but survivable risk", () => {
  const byFire = simNights(2000, g => { g.mode = "sleep"; g.beds = [fx + "," + fy]; g.fires = [{ x: fx, y: fy, until: g.time + 30 }]; });
  assert.equal(byFire.encounters, 0, "with a fire, no encounters"); assert.equal(byFire.deaths, 0);
  const exposed = simNights(2000, g => { g.mode = "sleep"; g.beds = [fx + "," + fy]; });
  assert.ok(exposed.encounters > 0.2 && exposed.encounters < 0.37, "forest sleeper encounter rate " + exposed.encounters.toFixed(3) + " (about 28% a night)");
  assert.ok(exposed.hurt > 0.12 && exposed.hurt < 0.3, "forest sleeper injury rate " + exposed.hurt.toFixed(3) + " (about 21% a night)");
  assert.equal(exposed.deaths, 0, "one night never kills a healthy sleeper");
  const sheltered = simNights(2000, g => { g.mode = "sleep"; g.shelters = [fx + "," + fy]; });
  assert.ok(sheltered.encounters > 0.03 && sheltered.encounters < exposed.encounters / 2,
    "shelter cuts encounters hard: " + sheltered.encounters.toFixed(3) + " vs " + exposed.encounters.toFixed(3));
  const grass = simNights(2000, g => { g.x = gx; g.y = gy; });
  assert.ok(grass.encounters > 0.04 && grass.encounters < 0.12, "open ground encounter rate " + grass.encounters.toFixed(3) + " (about 8% a night)");
  const plain = simNights(2000, () => {});
  const raw = simNights(2000, g => { g.inv.fish = 2; });
  assert.ok(raw.encounters > plain.encounters * 1.2, "raw food draws them: " + raw.encounters.toFixed(3) + " vs " + plain.encounters.toFixed(3));
  assert.equal(plain.deaths + raw.deaths + sheltered.deaths + grass.deaths, 0, "no deaths in any band");
});

test("planner: a fire before dark when predators are likely, and sleep lights or feeds one", () => {
  const q = { acts: S.ACTS, WOOD: S.WOOD, isNight: S.isNight, weather: () => "clear", sheltered: s => S.sheltered(s, world),
    hasNear: (s, kind) => !!S.findNear(world, s, kind), predatorRisk: s => S.predatorRisk(s, world) };
  const dusk = o => { const g = man({ time: hour(5, 12), ...o }); g.inv.wood = 4; return g; };
  assert.deepEqual(P.predatorDue(dusk(), "chop", "chop", q).steps, [{ act: "fire" }]);
  assert.match(P.predatorDue(dusk(), "chop", "chop", q).say, /hunts after dark/);
  assert.equal(P.predatorDue(dusk({ time: hour(5, 4) }), "chop", "chop", q), null, "not at mid-morning");
  assert.equal(P.predatorDue(dusk({ time: hour(2, 12) }), "chop", "chop", q), null, "not in the first two days");
  assert.equal(P.predatorDue(dusk({ fires: [{ x: fx, y: fy, until: hour(5, 12) + 20 }] }), "chop", "chop", q), null, "a fire already burns");
  assert.equal(P.predatorDue(dusk({ x: gx, y: gy, shelters: [gx + "," + gy] }), "chop", "chop", q), null, "sheltered open ground is safe enough");
  assert.equal(P.predatorDue(dusk(), "chop", "eat", q), null, "urgent work goes first");
  assert.equal(P.predatorDue(dusk(), "eat", "chop", q), null, "only before hard work");
  // In a plan: the fire is lit before the chopping, on a clear dusk.
  let day = 3; while (S.weatherOfDay(world.seed, day) !== "clear") day++;
  const g = man({ time: hour(day, 12) }); g.inv.wood = 4;
  const r = S.runPlan(g, world, S.sanitizePlan({ steps: [{ act: "chop" }] }, world), () => 0.3);
  const acts = r.events.filter(e => e.act !== "goto").map(e => e.act);
  assert.ok(acts.indexOf("fire") >= 0 && acts.indexOf("fire") < acts.indexOf("chop"), acts.join());
  assert.ok(r.events.some(e => /light a fire before/.test(e.msg)));
  // Sleep: someone who has seen the sign lights a fire first, whoever he is; a short fire is fed.
  const sleeper = man({ time: hour(day, 16) }); sleeper.inv.wood = 2;
  const slept = S.runPlan(sleeper, world, S.sanitizePlan({ steps: [{ act: "sleep" }] }, world), () => 0.3);
  assert.deepEqual(slept.events.filter(e => e.act !== "goto" && e.act !== "plan").map(e => e.act), ["fire", "sleep"]);
  const short = man({ time: hour(day, 16), fires: [{ x: fx, y: fy, until: hour(day, 16) + 3 }] }); short.inv.wood = 1;
  const fed = S.runPlan(short, world, S.sanitizePlan({ steps: [{ act: "sleep" }] }, world), () => 0.3);
  assert.deepEqual(fed.events.filter(e => e.act !== "goto" && e.act !== "plan").map(e => e.act), ["stoke", "sleep"], "a fire that will not last the sleep is fed");
  const daySleeper = man({ time: hour(day, 4) }); daySleeper.inv.wood = 2;
  const daySlept = S.runPlan(daySleeper, world, S.sanitizePlan({ steps: [{ act: "sleep" }] }, world), () => 0.3);
  assert.deepEqual(daySlept.events.filter(e => e.act !== "goto" && e.act !== "plan").map(e => e.act), ["sleep"], "a daytime sleep that ends before dark needs no fire");
});

test("HUD warning at dusk, status line, log lines and the painter's eyes", () => {
  const dusk = o => man({ time: hour(5, 12), ...o });
  assert.ok(Hud.badges(dusk(), world).some(b => b.text === "predators tonight" && b.cls === "bad"), "warned at dusk in the forest");
  assert.ok(!Hud.badges(dusk({ fires: [{ x: fx, y: fy, until: hour(5, 12) + 20 }] }), world).some(b => /predators/.test(b.text)), "a lasting fire: no warning");
  assert.ok(Hud.badges(dusk({ fires: [{ x: fx, y: fy, until: hour(5, 12) + 3 }] }), world).some(b => /predators/.test(b.text)), "a dying fire still warns");
  assert.ok(!Hud.badges(dusk({ time: hour(2, 12) }), world).some(b => /predators/.test(b.text)), "not in the first two days");
  assert.ok(!Hud.badges(dusk({ time: hour(5, 4) }), world).some(b => /predators/.test(b.text)), "not in the morning");
  assert.ok(!Hud.badges(dusk({ x: gx, y: gy, shelters: [gx + "," + gy] }), world).some(b => /predators/.test(b.text)), "sheltered open ground: no warning");
  assert.match(S.statusText(dusk(), world), /Predators hunt after dark and no fire burns near you/);
  assert.ok(!/Predators hunt/.test(S.statusText(dusk({ predators: S.emptyPredators() }), world)), "not before the sign");
  // The encounter reaches the log and marks its playback step; the scene carries the eyes that night only.
  const g = man({ time: hour(5, 16), beds: [fx + "," + fy] });
  const r = S.runPlan(g, world, S.sanitizePlan({ steps: [{ act: "sleep" }] }, world), seq(0, 0.99));
  assert.ok(T.logLines(r.events).some(([, t]) => /mauls you/.test(t)), "log line");
  assert.ok(r.events.some(e => e.predator), "the event is marked for the painter");
  const steps = T.timeline(r.events, r.trail, { t: hour(5, 16), v: S.vitals(g) }, world.seed);
  assert.ok(steps.some(s => s.predator), "the timeline step carries it");
  assert.equal(Hud.after({ player: { x: fx, y: fy }, fires: [], shelters: [] }, { kind: "work", act: "sleep", ok: true, predator: true }).predator, true);
  assert.equal(Hud.scene(man({ time: hour(5, 18), predators: { sign: 3, met: true, last: hour(5, 17) } }), world).predator, true, "eyes linger that night");
  assert.equal(Hud.scene(man({ time: hour(6, 4), predators: { sign: 3, met: true, last: hour(5, 17) } }), world).predator, false, "gone by morning");
  const rec = () => { const fills = []; return { fills, beginPath() {}, moveTo() {}, lineTo() {}, closePath() {}, ellipse() {}, fill() { fills.push(this.fillStyle) }, stroke() {}, save() {}, restore() {}, fillRect() {} }; };
  const rows = ["GGG", "GGG", "GGG"], v = Iso.view(3, 3, { lift: 34 });
  const eyes = o => { const x = rec(); V.drawScene(x, v, rows, { player: { x: 1, y: 1 }, ...o }); return x.fills.filter(f => String(f).startsWith("rgba(255,214,90")); };
  assert.equal(eyes({ night: true, predator: true }).length, 2, "two eyes in the dark");
  assert.equal(eyes({ night: true }).length, 0, "none without an encounter");
  assert.equal(eyes({ predator: true }).length, 0, "none by day");
});

test("old saves have seen no sign, junk is cleaned, and a new castaway starts unwarned", () => {
  const g = man(); delete g.predators;
  assert.deepEqual(S.cleanState(g, world).predators, S.emptyPredators());
  const junk = man({ predators: { sign: "yes", met: 1, last: -4 } });
  assert.deepEqual(S.cleanState(junk, world).predators, S.emptyPredators());
  const kept = man({ time: hour(5, 18), predators: { sign: 3, met: true, last: hour(5, 17) } });
  assert.deepEqual(S.cleanState(kept, world).predators, { sign: 3, met: true, last: hour(5, 17) });
  const save = T.cleanSave({ v: T.SAVE_V, world, g: man() });
  assert.deepEqual(save.g.predators, { sign: 3, met: true, last: null }, "a current save round-trips");
  const prev = man({ time: hour(9, 4), predators: { sign: 3, met: true, last: hour(8, 20) } });
  assert.deepEqual(S.legacyGame(world, {}, prev, 30, []).predators, S.emptyPredators(), "the next castaway has seen no sign");
});

test("party predators (C6): company deters, one encounter a tick, sign is shared, fire/shelter per actor", () => {
  const partyAt = (n, o = {}) => {
    const g = S.newGame(world, { bg: "office" },
      [{ name: "Mara" }, { name: "Ivo" }].slice(0, n - 1));
    Object.assign(g, { time: hour(5, 15), predators: { sign: 3, met: true, last: null } });
    for (const a of g.actors) Object.assign(a, { x: fx, y: fy, hunger: 100, thirst: 100, warmth: 100, energy: 100 });
    return Object.assign(g, o);
  };
  const lone = S.predatorRisk(partyAt(1), world);
  const duoRisk = S.predatorRisk(partyAt(2), world);
  const trioRisk = S.predatorRisk(partyAt(3), world);
  assert.ok(Math.abs(duoRisk - lone / Math.SQRT2) < 1e-9, "two together: risk / sqrt(2)");
  assert.ok(Math.abs(trioRisk - lone / Math.sqrt(3)) < 1e-9, "three together: risk / sqrt(3)");
  const anyEncounter = p => 1 - (1 - p) ** 3;
  assert.ok(anyEncounter(trioRisk) < lone * 2, "party encounter chance is not 3x lone");
  // Split up: a companion alone in the forest keeps the full lone risk,
  // while the hero by a fire is safe — protection is per actor/position.
  const split = partyAt(2, { fires: [{ x: fx, y: fy, until: hour(5, 15) + 10 }] });
  split.actors[1].x = fx + 5;
  assert.equal(S.predatorRisk(split, world), 0, "hero by the fire: safe");
  assert.ok(S.predatorRisk(S.actorView(split, 1), world) > 0, "companion away from it: at risk");
  // One hunter: even with every roll succeeding, one encounter a tick.
  const g = partyAt(3);
  const notes = S.tick(g, "work", () => 0, world);
  assert.equal(notes.filter(n => /Eyes shine|slip away|drive the predator|catches you|fight the predator/.test(n)).length, 1,
    notes.join(" | "));
  // Shared sign: whoever is out first warns the whole party, once.
  const fresh = partyAt(3, { predators: S.emptyPredators(), time: hour(3, 15) });
  const signNotes = S.tick(fresh, "work", () => 0, world);
  assert.equal(signNotes.filter(n => /tracks circling/.test(n)).length, 1, "sign shown once, to the party");
  assert.equal(fresh.predators.sign, 3);
  assert.ok(S.predatorsKnown(S.actorView(fresh, 2)), "a companion shares the sign knowledge");
});
