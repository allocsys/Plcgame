import test from "node:test";
import assert from "node:assert/strict";
import S from "../../../engine/index.js";
import T from "../../../engine/story/turn.js";
import Mood from "../../../engine/character/mood.js";
import Intent from "../../../engine/planning/intent.js";
import Craft from "../../../engine/items/craft.js";
import Tiles from "../../../engine/world/tiles.js";
import Journal from "../../../engine/story/journal.js";
import Hud from "../../../engine/story/hud.js";

// A state on a clear ship day at mid-morning, mirror in pack, standing on rocks.
function shipDayState(over = {}) {
  for (let seed = 1; seed < 400; seed++) {
    const world = S.genWorld(seed), g = S.newGame(world, { name: "Joe", bg: "castaway" });
    for (let day = 3; day < 60; day++) {
      g.time = (day - 1) * S.DAY_LEN + 8;
      if (S.shipToday(g) && S.mirrorSky(g)) {
        const rock = S.findNear(world, g, "rocks"); if (!rock) continue;
        [g.x, g.y] = rock; g.inv.mirror = 1; Object.assign(g, over);
        return { world, g };
      }
    }
  }
  throw new Error("no clear ship day");
}
function deadSave(xp = {}) {
  const s = T.fresh(7, { name: "Mara", bg: "hunter" }, { mode: "permadeath" });
  Object.assign(s.g, { time: 20 * S.DAY_LEN + 5, hp: 0, over: true, cause: "starved" });
  Object.assign(s.g.xp, xp);
  return T.cleanSave(JSON.parse(JSON.stringify(s)));
}

test("graves: respects grants remembered + inspired + a bounded lesson, once a day per grave", () => {
  const n = T.continueLegacy(deadSave({ hunting: 400 }), { name: "Joe", bg: "castaway" }, 20);
  const camp = n.g.camps.at(-1); camp.found = true;
  assert.equal(camp.skill, "hunting", "the grave remembers what she was best at");
  Object.assign(n.g, { x: camp.x, y: camp.y }); n.g.xp.hunting = 0;
  const ev = S.doAct(n.g, n.world, "respects", () => 0.5);
  assert.ok(ev.ok); assert.match(ev.msg, /Mara — 21 days, starved/); assert.match(ev.msg, /\+5 hunting xp/);
  assert.ok(Mood.has(n.g, "remembered") && Mood.has(n.g, "inspired"));
  assert.equal(n.g.xp.hunting, 5);
  const t = n.g.time, again = S.doAct(n.g, n.world, "respects", () => 0.5);
  assert.equal(again.ok, false); assert.match(again.msg, /already paid/);
  assert.equal(n.g.xp.hunting, 5, "no second lesson the same day"); assert.equal(n.g.time, t, "refused in place");
  n.g.time += S.DAY_LEN; // tomorrow the lesson is there again, still small
  assert.ok(S.doAct(n.g, n.world, "respects", () => 0.5).ok);
  assert.equal(n.g.xp.hunting, 10);
});

test("graves: no found grave, no respects; tap and describe name the inscription", () => {
  const { world, g } = shipDayState();
  assert.equal(S.doAct(g, world, "respects", () => 0.5).ok, false);
  g.camps = [{ x: g.x, y: g.y, who: "Mara", bg: "hunter", days: 21, cause: "starved", died: 0, journal: [], found: true, loot: { inv: {}, gear: [], wear: {}, tools: {} }, spoiled: 0, skill: "hunting", respectsDay: 0 }];
  const tap = Tiles.action(g, world, { i: g.x + 1, j: g.y }); // beside her: not the grave tile
  assert.ok(tap);
  const at = { ...g, x: g.x + 1 };
  const plan = Tiles.action(at, world, { i: g.x, j: g.y });
  assert.deepEqual(plan.steps.at(-1), { act: "respects" }); assert.match(plan.label, /pay respects at Mara's grave/);
  assert.match(Tiles.describe(g, world, { i: g.x, j: g.y }), /Mara's grave, carved "Mara — 21 days, starved"/);
  const j = Journal.journal({ g, mem: {}, legacy: [], world }).map(b => b.text || (b.items || []).join(" ")).join(" ");
  assert.match(j, /Graves/); assert.match(j, /Pay respects there once a day for their hunting lesson/);
});

test("inherited skills: a quarter of the top two, capped at level 3, recorded as a gift", () => {
  const n = T.continueLegacy(deadSave({ hunting: 400, fishing: 160, crafting: 90 }), { name: "Joe", bg: "castaway" }, 20);
  assert.equal(n.g.xp.hunting, S.INHERIT_CAP, "400 xp quarters to 100, capped at 90");
  assert.equal(S.skill(n.g, "hunting"), 3);
  assert.equal(n.g.xp.fishing, 40); assert.equal(S.skill(n.g, "fishing"), 2);
  assert.equal(n.g.xp.crafting, 0, "only the top two come down");
  assert.equal(n.g.legacyGift.who, "Mara");
  assert.deepEqual(Object.keys(n.g.legacyGift.skills).sort(), ["fishing", "hunting"]);
  const j = Journal.journal({ ...n, mem: {} }).map(b => b.text || "").join(" ");
  assert.match(j, /What Mara left/); assert.match(j, /hunting level 3/);
  // A background that already knows more keeps its own start (fisher fishing 4 > inherited 2).
  const f = T.continueLegacy(deadSave({ fishing: 160 }), { name: "Joe", bg: "fisher" }, 20);
  assert.equal(S.skill(f.g, "fishing"), 4);
  // Nobody skilled, nothing inherited.
  assert.deepEqual(S.inheritedSkills({ xp: { hunting: 9 } }), []);
});

test("legacy camp state is recorded for the journal (structures, raft, dog)", () => {
  const s = deadSave({ hunting: 100 });
  s.g.shelters = [s.g.x + "," + s.g.y]; s.g.huts = [...s.g.shelters]; s.g.firepits = [[s.g.x, s.g.y]];
  s.g.raft = { x: s.g.x, y: s.g.y, hull: 80 };
  s.g.dog = { ...s.g.dog, state: "tamed", hp: 10, x: s.g.x, y: s.g.y, seen: true };
  const n = T.continueLegacy(T.cleanSave(JSON.parse(JSON.stringify(s))), { name: "Joe" }, 5);
  assert.equal(n.g.legacyGift.camp.firepits, 1, "stone firepits simply remain");
  assert.ok(n.g.legacyGift.camp.raftHull > 0 && n.g.legacyGift.camp.raftHull < 80, "the raft weathered");
  assert.equal(n.g.legacyGift.camp.dog, true, "the dog waits");
  const j = Journal.journal({ ...n, mem: {} }).map(b => b.text || "").join(" ");
  assert.match(j, /Still standing from their camp/); assert.match(j, /dog waits at the old camp/);
});

test("mirror: made at a bench from a shell and stones; flash counts like a signal fire", () => {
  const { world, g } = shipDayState();
  g.inv = { ...g.inv, mirror: 0, shell: 1, stones: 2 }; g.benches = [[g.x, g.y]];
  assert.ok(S.doAct(g, world, "make", () => 0.5, { item: "mirror" }).ok);
  assert.equal(g.inv.mirror, 1); assert.equal(g.inv.shell, 0);
  const ev = S.doAct(g, world, "flash", () => 0); // a low roll is seen
  assert.ok(ev.ok); assert.match(ev.msg, /dips in answer to your flash \(1\/3\)/);
  assert.equal(g.signalDays.length, 1);
  assert.ok(Mood.has(g, "hopeful"));
  assert.equal(S.doAct(g, world, "flash", () => 0).ok, false, "already seen today");
  // The third seen day rescues, mirror or smoke.
  const { world: w2, g: g2 } = shipDayState({ signalDays: [1, 2] });
  const end = S.doAct(g2, w2, "flash", () => 0);
  assert.ok(g2.escaped && g2.over); assert.match(end.msg, /third ship to catch your flash/);
});

test("mirror gating: no mirror, night, foul sky, off the high ground, once a day, no ship", () => {
  const { world, g } = shipDayState();
  const noMirror = { ...g, inv: { ...g.inv, mirror: 0 } };
  assert.match(S.doAct(noMirror, world, "flash", () => 0).msg, /no signal mirror/);
  const night = { ...g, time: g.time + 10 }; // into the night of the same ship day
  assert.ok(S.isNight(night.time));
  assert.match(S.doAct(night, world, "flash", () => 0).msg, /clear daylight/);
  assert.equal(night.mirrorDay, 0, "a refused flash does not spend the day");
  // A missed flash on a ship day spends the attempt but counts nothing.
  const miss = shipDayState(); const ev = S.doAct(miss.g, miss.world, "flash", () => 0.99);
  assert.ok(ev.ok); assert.match(ev.msg, /does not turn/); assert.equal(miss.g.signalDays.length, 0);
  assert.match(S.doAct(miss.g, miss.world, "flash", () => 0).msg, /already flashed/);
  // No ship: the flash is wasted and says when one is expected.
  const calm = shipDayState(); calm.g.time += S.DAY_LEN;
  while (S.shipToday(calm.g) || !S.mirrorSky(calm.g)) calm.g.time += S.DAY_LEN;
  const wasted = S.doAct(calm.g, calm.world, "flash", () => 0);
  assert.match(wasted.msg, /No ship passes/); assert.equal(calm.g.signalDays.length, 0);
  assert.equal(calm.g.mirrorDay, S.dayNum(calm.g.time));
});

test("mirror odds: sky-bound, lookout and crafting help, never certain", () => {
  const { g } = shipDayState();
  const base = S.mirrorOdds(g); assert.ok(base >= 0.5 && base <= 0.6, "clear-day base " + base);
  const up = { ...g, lookouts: [[g.x, g.y]] };
  assert.ok(Math.abs(S.mirrorOdds(up) - base - 0.15) < 1e-9, "a lookout adds 0.15");
  const skilled = { ...up, xp: { ...g.xp, crafting: 1000 } };
  assert.ok(S.mirrorOdds(skilled) <= 0.85);
  assert.equal(S.mirrorOdds({ ...g, time: g.time + 10 }), 0, "no sun at night");
});

test("ship schedule: deterministic, exact for the sharp-eyed, bounded error otherwise", () => {
  const { world, g } = shipDayState();
  while (S.shipToday(g) || S.nextShipIn(g.wseed, S.dayNum(g.time)) !== 1) g.time -= S.DAY_LEN; // a day with a ship tomorrow, none today
  const a = S.shipHint(g), b = S.shipHint(g);
  assert.deepEqual(a, b, "the reading holds still all day");
  assert.equal(a.truth, 1);
  assert.ok(Math.abs(a.inDays - a.truth) <= 1, "average intuition is off by at most a day");
  const sharp = { ...g, char: { ...g.char, intuition: 5 } };
  assert.equal(S.shipHint(sharp).inDays, 1); assert.ok(S.shipHint(sharp).sure);
  const up = { ...g, lookouts: [[g.x, g.y]] };
  assert.equal(S.shipHint(up).inDays, 1, "from a lookout the reading is exact");
  const dull = { ...g, char: { ...g.char, intuition: 1 } };
  assert.ok(Math.abs(S.shipHint(dull).inDays - 1) <= 2);
  g.time += S.DAY_LEN;
  assert.ok(S.shipHint(g).today); assert.match(S.shipHint(g).text, /sail is in sight/);
  assert.match(S.statusText(g, world), /sail is in sight/);
  assert.ok(Hud.badges(g, world).some(x => x.text === "sail in sight"));
  const clear = shipDayState(); assert.equal(Hud.scene(clear.g, clear.world).glint, true, "mirror + ship + clear day glints");
  const j = Journal.journal({ g, mem: {}, legacy: [], world }).map(x => x.text || "").join(" ");
  assert.match(j, /signal mirror/); assert.match(j, /sail is in sight/);
});

test("intent, craft panel and planner: flash/respects are asked for, never chosen unasked", () => {
  assert.deepEqual(Intent.parse("flash the mirror").steps, [{ act: "flash" }]);
  assert.deepEqual(Intent.parse("pay respects").steps, [{ act: "respects" }]);
  assert.deepEqual(Intent.parse("make a signal mirror").steps, [{ act: "make", item: "mirror" }]);
  assert.deepEqual(Intent.parse("go to the grave").steps, [{ act: "goto", to: "remains" }]);
  const { world, g } = shipDayState();
  assert.ok(Intent.suggest(g, world).includes("flash the mirror"), "a ship day suggests the flash");
  const opts = Craft.options(g);
  assert.ok(opts.some(o => o.act === "flash" && o.enabled));
  assert.ok(opts.some(o => o.act === "respects"));
  assert.ok(opts.some(o => o.act?.item === "mirror"));
  // The planner tends needs around work; it never flashes, mourns or launches on its own.
  const hungry = { ...g, hunger: 5, inv: { ...g.inv, berries: 2 } };
  const run = S.runPlan(hungry, world, S.sanitizePlan({ steps: [{ act: "chop" }] }, world), () => 0.5);
  assert.ok(!run.events.some(e => ["flash", "respects", "launch"].includes(e.act)));
});

test("save and old-save: mirror day, gift and grave fields are additive and repaired", () => {
  const n = T.continueLegacy(deadSave({ hunting: 400 }), { name: "Joe" }, 20);
  n.g.mirrorDay = 3; n.g.inv.mirror = 1; n.g.camps.at(-1).respectsDay = 2;
  const back = T.cleanSave(JSON.parse(JSON.stringify(n)));
  assert.equal(back.g.mirrorDay, 3); assert.equal(back.g.inv.mirror, 1);
  assert.equal(back.g.legacyGift.who, "Mara"); assert.equal(back.g.camps.at(-1).respectsDay, 2);
  assert.equal(back.g.camps.at(-1).skill, "hunting");
  const old = JSON.parse(JSON.stringify(n));
  delete old.g.mirrorDay; delete old.g.legacyGift; delete old.g.actors[0].inv.mirror;
  delete old.g.camps.at(-1).skill; delete old.g.camps.at(-1).respectsDay;
  const cleaned = T.cleanSave(old);
  assert.equal(cleaned.g.mirrorDay, 0); assert.equal(cleaned.g.legacyGift, null); assert.equal(cleaned.g.inv.mirror, 0);
  assert.ok(cleaned.g.camps.at(-1).skill, "an old grave still has a lesson (its background's best)");
  assert.equal(cleaned.g.camps.at(-1).respectsDay, 0);
  const junk = JSON.parse(JSON.stringify(n));
  junk.g.legacyGift = { who: 7, skills: { hunting: 99999, flying: 5, fishing: 40, crafting: 40 }, camp: { shelters: 99, raftHull: 500, dog: "yes" } };
  junk.g.mirrorDay = -4;
  const fixed = T.cleanSave(junk);
  assert.equal(fixed.g.mirrorDay, 0);
  assert.ok(fixed.g.legacyGift.skills.hunting <= S.INHERIT_CAP);
  assert.equal(Object.keys(fixed.g.legacyGift.skills).length, 2);
  assert.ok(fixed.g.legacyGift.camp.shelters <= 12 && fixed.g.legacyGift.camp.raftHull <= 100);
  assert.equal(fixed.g.legacyGift.camp.dog, false);
});
