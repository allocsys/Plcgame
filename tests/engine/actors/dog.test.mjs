import { test } from "node:test";
import assert from "node:assert/strict";
import S from "../../../engine/index.js";
import Mood from "../../../engine/character/mood.js";
import Pl from "../../../engine/planning/planner.js";
import Intent from "../../../engine/planning/intent.js";
import Hud from "../../../engine/story/hud.js";
import Journal from "../../../engine/story/journal.js";
import Tiles from "../../../engine/world/tiles.js";
import Craft from "../../../engine/items/craft.js";
import Iso from "../../../view/iso/iso.js";
import V from "../../../view/iso/isoview.js";

const world = S.genWorld(7);
const run = (g, steps, rng = () => 0.5) => S.runPlan(g, world, S.sanitizePlan({ steps }, world), rng);
const man = o => Object.assign(S.newGame(world, { bg: "office" }), o);
const dog = (g, o) => { g.dog = { ...S.emptyDog(world.seed), seen: true, x: g.x + 1, y: g.y, ...o }; return g; };
const msgs = r => r.events.flatMap(e => [e.msg, ...e.notes]).join("\n");

test("arrival: drawn to camp from day 3 by fire or food, by day 6 regardless, deterministic", () => {
  const early = man({ time: 1 * 24, inv: { ...man({}).inv, meat: 1 } });
  run(early, [{ act: "wait" }]);
  assert.equal(early.dog.seen, false, "no dog before day 3");
  const drawn = () => { const g = man({ time: 2 * 24 }); g.inv.meat = 1; const r = run(g, [{ act: "wait" }]); return { g, r }; };
  const a = drawn(), b = drawn();
  assert.equal(a.g.dog.state, "wild"); assert.equal(a.g.dog.seen, true);
  assert.match(msgs(a.r), /wild dog has come/);
  assert.deepEqual(a.g.dog, b.g.dog, "same seed, same dog, same tile");
  assert.equal(Math.abs(a.g.dog.x - a.g.x) + Math.abs(a.g.dog.y - a.g.y), 1, "arrives beside the camp");
  const bare = man({ time: 4 * 24 }); // no fire, no food, no shelter: hunger still brings him by day 6
  run(bare, [{ act: "wait" }]); assert.equal(bare.dog.seen, false);
  bare.time = 5 * 24; run(bare, [{ act: "wait" }]); assert.equal(bare.dog.seen, true);
});

test("taming: feeding wins trust over days, the first portion of a day counting most", () => {
  const g = dog(man({ time: 3 * 24 }), { state: "wild", hunger: 50 });
  g.inv.meat = 6; g.inv.berries = 2;
  let r = run(g, [{ act: "feed" }]);
  assert.equal(g.dog.state, "taming"); assert.equal(g.dog.trust, 34); assert.equal(g.inv.meat, 5, "scraps first: meat before berries");
  g.dog.hunger = 40; r = run(g, [{ act: "feed" }]);
  assert.ok(g.dog.trust < 50, "a second portion the same day wins little trust: " + g.dog.trust);
  g.time += 24; g.dog.hunger = 40; run(g, [{ act: "feed" }]);
  assert.equal(g.dog.state, "taming");
  g.time += 24; g.dog.hunger = 40; r = run(g, [{ act: "feed" }]);
  assert.equal(g.dog.state, "tamed"); assert.equal(g.dog.following, true);
  assert.match(msgs(r), new RegExp("you call him " + g.dog.name));
  // A full dog refuses, and nothing is spent.
  g.dog.hunger = 95; const meat = g.inv.meat;
  r = run(g, [{ act: "feed" }]);
  assert.equal(r.events.at(-1).ok, false); assert.equal(g.inv.meat, meat);
  // Named food is honoured.
  g.dog.hunger = 40; run(g, [{ act: "feed", item: "berries" }]);
  assert.equal(g.inv.berries, 1);
});

test("follow, stay, call: he trots after you, waits when told, comes when called", () => {
  const seg = (() => { for (let y = 0; y < world.rows.length; y++) for (let x = 0; x + 4 < world.rows[y].length; x++)
    if ([0, 1, 2, 3, 4].every(n => S.walkable(world, x + n, y))) return [x, y]; })();
  const g = dog(man({ time: 24, x: seg[0], y: seg[1] }), { state: "tamed", trust: 100, hunger: 80, following: true, x: seg[0] + 4, y: seg[1] });
  for (let n = 0; n < 4 && S.dogDist(g) > 1; n++) run(g, [{ act: "wait" }]);
  assert.ok(S.dogDist(g) <= 1, "caught up to your heels: " + S.dogDist(g));
  run(g, [{ act: "stay" }]);
  assert.equal(g.dog.following, false);
  const at = [g.dog.x, g.dog.y];
  g.x += 3; run(g, [{ act: "wait" }]);
  assert.deepEqual([g.dog.x, g.dog.y], at, "a staying dog stays");
  const r = run(g, [{ act: "call" }]);
  assert.equal(g.dog.following, true); assert.ok(S.dogDist(g) <= 1, "called in beside you");
  assert.match(msgs(r), /comes trotting in/);
  // goto and approach know the dog kind.
  assert.ok(S.KINDS.includes("dog"));
  g.dog.x = g.x + 2; g.dog.y = g.y;
  assert.equal(S.atKind(g, world, "dog", g.dog.x, g.dog.y), true);
  assert.equal(S.approach(g, world, "feed", {}), "dog");
  assert.equal(Intent.parse("go to the dog").steps[0].to, "dog");
});

test("benefits: hunt odds, retrieved game, predator warning and risk, company against loneliness", () => {
  const withDog = dog(man({ time: 24 }), { state: "tamed", trust: 100, hunger: 80, following: true });
  const alone = man({ time: 24 });
  assert.ok(Math.abs(S.chance(withDog, "hunt", world) - S.chance(alone, "hunt", world) - S.DOG.hunt) < 0.01, "hunt odds up by about the bounded amount");
  const night = g => { g.time = 5 * 24 + 20; return g; };
  assert.ok(Math.abs(S.predatorRisk(night(withDog), world) / S.predatorRisk(night(alone), world) - S.DOG.pred) < 1e-9, "predator risk cut to three quarters");
  // Sign a night early: day 2, the dog stiffens at the tracks.
  const wary = dog(man({ time: 1 * 24 + 20 }), { state: "tamed", trust: 100, hunger: 80, following: true });
  const r = run(wary, [{ act: "wait" }], () => 0.99);
  assert.match(msgs(r), /stiffens and growls/);
  // Retrieved small game on a successful hunt.
  const spot = S.animals(world).find(a => ["deer", "goat"].includes(a.kind));
  const hunter = dog(man({ time: 24, x: spot.x, y: spot.y }), { state: "tamed", trust: 100, hunger: 80, following: true, x: spot.x, y: spot.y });
  const rolls = [0, 0]; let i = 0;
  const hr = run(hunter, [{ act: "hunt" }], () => rolls[Math.min(i++, rolls.length - 1)]);
  assert.match(msgs(hr), /retrieves a rabbit/);
  // Mood: a companion driver, no days-alone drag, and no lonely effect at dawn.
  const ctx = S.moodContext(withDog, world);
  assert.equal(ctx.dog, true);
  const t = Mood.target(withDog, ctx);
  assert.ok(t.drivers.some(d => d.label.startsWith("company")), JSON.stringify(t.drivers));
  assert.ok(!t.drivers.some(d => d.label === "days alone"));
  const dawn = man({ time: 5 * 24, mood: 40, effects: [] });
  Mood.age(dawn, { dog: true, dogName: "Pip" });
  assert.ok(!dawn.effects.some(e => e.kind === "lonely"), "no lonely effect with a dog");
  const dawnAlone = man({ time: 5 * 24, mood: 40, effects: [] });
  Mood.age(dawnAlone, {});
  assert.ok(dawnAlone.effects.some(e => e.kind === "lonely"), "alone, it still lands");
  // A starved or badly hurt dog helps nobody.
  const starved = dog(man({ time: 24 }), { state: "tamed", trust: 100, hunger: 5, following: true });
  assert.equal(S.dogWith(starved), false);
  alone.time = 24;
  assert.equal(S.chance(starved, "hunt", world), S.chance(alone, "hunt", world));
});

test("hunger and trust decay: starved, he leaves; waiting at camp, he scavenges; fed camps draw him back", () => {
  const g = dog(man({ time: 24 }), { state: "tamed", trust: 40, hunger: 8, following: true });
  for (let n = 0; n < 80 && g.dog.state === "tamed"; n++) { g.hunger = 80; g.thirst = 80; g.energy = 80; run(g, [{ act: "wait" }], () => 0.99); }
  assert.equal(g.dog.state, "gone", "trust starved below the leaving line");
  assert.equal(g.dog.following, false);
  // He comes back to a camp that smells of food, wary again.
  g.time = g.dog.goneAt + S.DOG.returnAfter + 1; g.inv.meat = 1;
  const r = run(g, [{ act: "wait" }]);
  assert.equal(g.dog.state, "taming"); assert.ok(g.dog.trust <= 45);
  assert.match(msgs(r), /comes back to the edge of camp/);
  // A dog told to stay scavenges: hunger floors, trust holds, however long you are away.
  const camp = dog(man({ time: 24 }), { state: "tamed", trust: 90, hunger: 50, following: false });
  camp.dog.x = camp.x + 10; camp.dog.y = camp.y;
  for (let n = 0; n < 48; n++) { camp.hunger = 80; camp.thirst = 80; camp.energy = 80; run(camp, [{ act: "wait" }], () => 0.99); }
  assert.equal(camp.dog.state, "tamed"); assert.ok(camp.dog.hunger >= 30); assert.ok(camp.dog.trust >= 90);
});

test("injury, treatment and death", () => {
  const g = dog(man({ time: 24 }), { state: "tamed", trust: 100, hunger: 80, following: true });
  const notes = S.dogHurt(g, () => 0, 0.45, "in the fight with the boar");
  assert.equal(g.dog.injury, 1); assert.equal(g.dog.hp, 7); assert.match(notes.join(" "), /is hurt/);
  assert.deepEqual(S.dogHurt(g, () => 0.99, 0.45, "x"), [], "the roll can spare him");
  g.inv.herbs = 1;
  const r = run(g, [{ act: "treat", item: "dog" }]);
  assert.equal(g.dog.injury, 0); assert.equal(g.inv.herbs, 0); assert.match(msgs(r), /clean and bind/);
  // A bad wound left untreated kills him.
  const dying = dog(man({ time: 24 }), { state: "tamed", trust: 100, hunger: 80, following: true, injury: 3, hp: 1 });
  for (let n = 0; n < 12 && dying.dog.state !== "dead"; n++) { dying.hunger = 80; dying.thirst = 80; run(dying, [{ act: "wait" }], () => 0.99); }
  assert.equal(dying.dog.state, "dead"); assert.equal(dying.dog.following, false);
  assert.equal(Hud.scene(dying, world).dog, null, "a dead dog is not drawn");
  assert.match(JSON.stringify(Journal.journal({ g: dying, world, mem: {}, h: [] })), /is dead/);
  // The killing blow in a fight.
  const mauled = dog(man({ time: 24 }), { state: "tamed", trust: 100, hunger: 80, following: true, hp: 3 });
  assert.match(S.dogHurt(mauled, () => 0, 0.5, "throwing himself at the predator").join(" "), /is killed/);
  assert.equal(mauled.dog.state, "dead");
});

test("planner: fed from the surplus only, never from the castaway's own meal, once a command", () => {
  const q = { acts: { chop: { labour: true } }, within: () => true };
  const mk = (portions, hunger, state = "tamed") => { const g = dog(man({ hunger }), { state, trust: 100, hunger: 20, following: true }); g.inv.meat = portions; return g; };
  assert.equal(Pl.dogDue(mk(3, 80), "chop", "chop", q), null, "three portions is not a surplus");
  assert.equal(Pl.dogDue(mk(6, 30), "chop", "chop", q), null, "a hungry castaway eats first");
  assert.equal(Pl.dogDue(mk(6, 80, "wild"), "chop", "chop", q), null, "a wild dog is never fed unasked");
  assert.equal(Pl.dogDue(mk(6, 80), "chop", "eat", q), null, "not while the goal is eating");
  assert.equal(Pl.dogDue(mk(4, 80), "chop", "chop", q).steps[0].act, "feed");
  // In a real plan he is fed once, and at least three portions stay for the man.
  const forest = (() => { for (let y = 0; y < world.rows.length; y++) for (let x = 0; x < world.rows[y].length; x++) if (world.rows[y][x] === "F") return [x, y]; })();
  const g = dog(man({ time: 24, x: forest[0], y: forest[1], hunger: 85, thirst: 85, energy: 85 }), { state: "tamed", trust: 100, hunger: 20, following: true, x: forest[0], y: forest[1] });
  g.inv.meat = 5;
  run(g, [{ act: "chop" }], () => 0.5);
  assert.ok(g.dog.hunger > 50, "the planner fed him: " + g.dog.hunger);
  assert.ok(g.inv.meat >= 3, "the surplus bound held: " + g.inv.meat);
});

test("save: additive field, old saves get a wild dog to come, corrupt fields cleaned, legacy keeps him at camp", () => {
  const g = dog(man({ time: 24 }), { state: "tamed", trust: 95, hunger: 70, following: true });
  const back = S.cleanState(JSON.parse(JSON.stringify(g)), world);
  assert.equal(back.dog.state, "tamed"); assert.equal(back.dog.name, g.dog.name); assert.equal(back.dog.following, true);
  const old = JSON.parse(JSON.stringify(g)); delete old.dog;
  const fromOld = S.cleanState(old, world);
  assert.deepEqual([fromOld.dog.state, fromOld.dog.seen], ["wild", false], "an old save has a dog still to come");
  const corrupt = S.cleanState({ ...g, dog: { state: "purple", trust: 999, hunger: -5, hp: 99, injury: 9, name: 42, following: true, x: -3, y: "a" } }, world);
  assert.equal(corrupt.dog.state, "wild"); assert.ok(corrupt.dog.trust <= 100 && corrupt.dog.hunger >= 0 && corrupt.dog.hp <= 10 && corrupt.dog.injury <= 3);
  assert.equal(corrupt.dog.following, false); assert.equal(corrupt.dog.x, null); assert.equal(typeof corrupt.dog.name, "string");
  // Legacy: a tamed dog waits at the old camp for the next castaway, wary and to be won again.
  const prev = dog(man({ time: 10 * 24 }), { state: "tamed", trust: 100, hunger: 80, following: true });
  const next = S.legacyGame(world, { bg: "office" }, prev, 30, []);
  assert.equal(next.dog.state, "taming"); assert.equal(next.dog.name, prev.dog.name);
  assert.equal(next.dog.trust, 25); assert.equal(next.dog.following, false);
  assert.deepEqual([next.dog.x, next.dog.y], [prev.x, prev.y], "waiting at the camp");
  const far = S.legacyGame(world, { bg: "office" }, prev, 120, []);
  assert.equal(far.dog.state, "wild"); assert.equal(far.dog.seen, false, "a gap over ninety days is too long: a new wild dog may come");
});

test("surfaces: intent, HUD badge and scene, journal, status, tiles, craft, suggestions", () => {
  for (const [text, act] of [["feed the dog", "feed"], ["feed the dog meat", "feed"], ["give meat to the dog", "feed"], ["call the dog", "call"], ["follow me", "call"], ["tell the dog to stay", "stay"], ["dog stay", "stay"]])
    assert.equal(Intent.parse(text).steps[0].act, act, text);
  assert.deepEqual(Intent.parse("treat the dog").steps[0], { act: "treat", item: "dog" });
  assert.equal(Intent.parse("stay put").steps[0].act, "wait", "stay put is still waiting");
  assert.equal(Intent.parse("feed the fire").steps[0].act, "stoke", "feed the fire is still stoking");
  const g = dog(man({ time: 24 }), { state: "tamed", trust: 100, hunger: 18, following: true });
  g.inv.meat = 2;
  assert.ok(Hud.badges(g, world).some(b => b.icon === "dog"), "HUD badge");
  const sc = Hud.scene(g, world);
  assert.equal(sc.dog.state, "tamed"); assert.equal(sc.dog.following, true);
  assert.match(JSON.stringify(Journal.journal({ g, world, mem: {}, h: [] })), /Companion/);
  assert.match(S.statusText(g, world), /Dog: \w+ \(tamed/);
  assert.equal(Tiles.action(g, world, { i: g.dog.x, j: g.dog.y }).label, "feed the dog");
  assert.match(Tiles.describe(g, world, { i: g.dog.x, j: g.dog.y }), /the dog/);
  assert.ok(Craft.options(g).some(o => o.act.act === "feed" && o.enabled), "craft panel feeds him");
  assert.ok(Intent.suggest(g, world).includes("feed the dog"), "suggested when he is hungry");
});

test("painter: the dog is dynamic, deterministic, poses differ, far LOD is plainer", () => {
  const rows = world.rows, v = Iso.view(rows[0].length, rows.length, { lift: 34 });
  const rec = () => { const log = []; const x = { log };
    for (const m of ["beginPath", "closePath", "stroke", "save", "restore", "ellipse", "drawImage", "setTransform", "clearRect"]) x[m] = () => log.push(m);
    x.fillRect = () => log.push("rect"); x.moveTo = (a, b) => log.push("m" + a + "," + b); x.lineTo = (a, b) => log.push("l" + a + "," + b);
    x.fill = () => log.push("f" + x.fillStyle); return x; };
  const paint = o => { const x = rec(); V.drawScene(x, v, rows, o); return x.log.join("|"); };
  const base = { player: { x: 5, y: 5 }, shelters: [], fires: [], dark: 0, time: 2.5 };
  const withDog = { ...base, dog: { x: 6, y: 5, state: "tamed", following: true, injury: 0, hunger: 80 } };
  assert.equal(paint(withDog), paint(withDog), "deterministic");
  assert.notEqual(paint(withDog), paint(base), "the dog is drawn");
  const trot = paint({ ...withDog, walking: true }), sit = paint(withDog), sleep = paint({ ...withDog, act: "sleep" });
  assert.notEqual(trot, sit); assert.notEqual(sleep, sit); assert.notEqual(trot, sleep);
  assert.notEqual(paint({ ...withDog, time: 3.5 }), paint({ ...withDog, time: 2.5, walking: true }), "he animates");
  // Far from the player at follow zoom: plainer (fewer fills for the dog), same scene otherwise.
  const farDog = { ...base, player: { x: 0, y: 0 }, dog: { x: 20, y: 20, state: "tamed", following: false, injury: 0, hunger: 80 },
    viewport: { x: 0, y: 0, width: v.width, height: v.height }, zoom: 0.9 };
  const nearDog = { ...farDog, player: { x: 19, y: 20 } };
  const fills = o => paint(o).split("|").filter(l => l.startsWith("f")).length;
  assert.ok(fills(farDog) < fills(nearDog), "far dog drops the detail");
});
