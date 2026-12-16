import { test } from "node:test";
import assert from "node:assert/strict";
import S from "../../../engine/index.js";
import T from "../../../engine/story/turn.js";
import Hud from "../../../engine/story/hud.js";
import Journal from "../../../engine/story/journal.js";
import Mem from "../../../engine/story/memory.js";

const world = S.genWorld(7);
const party = () => S.newGame(world, { name: "Hero", bg: "castaway" },
  [{ name: "Mara", bg: "hunter" }, { name: "Ivo", bg: "fisher" }]);

test("party prompt: whole party in one call, capped per actor and in total at party 3", () => {
  const g = party();
  g.actors[1].hunger = 20; g.actors[1].task = { act: "fish", reason: "hungry ".repeat(30) };
  g.actors[2].rel.bond = 80;
  S.recordParty(g, "lesson", g.actors[1], "Mara learned " + "a very long lesson ".repeat(20));
  const block = T.partySummary(g);
  assert.ok(block.length <= T.PARTY_PROMPT.total, block.length + " <= " + T.PARTY_PROMPT.total);
  for (const line of block.replace(/^PARTY: /, "").split(" | "))
    assert.ok(line.length <= T.PARTY_PROMPT.perActor, line.length + ": " + line);
  assert.match(block, /Hero \(hero, you plan for them/);
  assert.match(block, /Mara \(companion, follow, hp \d+\/\d+, hunger critical/);
  assert.match(block, /fishing/);
  assert.match(block, /mood \w+/);
  assert.match(block, /Ivo .*bond devoted/);
  assert.match(block, /Remembers: Mara learned/);
  const user = T.userMessage(g, world, "let's fish", false);
  assert.ok(user.includes(block), "the party block rides the one turn call");
  const sys = T.system(world, Mem.emptyMem(), g);
  assert.match(sys, /party of castaways/);
  assert.match(sys, /plan steps only for the hero/);
  assert.match(sys, /engine decides outcomes and relation/);
});

test("lone-hero prompt is unchanged: no party block, alone wording", () => {
  const g = S.newGame(world, { name: "Hero" });
  assert.equal(T.partySummary(g), "");
  assert.ok(!T.userMessage(g, world, "fish", false).includes("PARTY:"));
  assert.match(T.system(world, Mem.emptyMem(), g), /a castaway alone/);
  assert.equal(T.system(world, Mem.emptyMem()), T.system(world, Mem.emptyMem(), g),
    "no party argument, no change");
});

test("party memory: joins, refusals, lessons recorded, capped and trimmed; old saves default", () => {
  const g = party();
  assert.deepEqual(g.partyLog.map(e => e.kind), ["join", "join"]);
  for (let i = 0; i < 40; i++) S.recordParty(g, "lesson", g.actors[1], "lesson " + i);
  assert.equal(g.partyLog.length, S.PARTY_LOG_MAX, "older party memory trimmed");
  assert.match(S.memoryLine(g, g.actors[1]), /lesson 39/);
  assert.match(S.memoryLine(g, g.actors[2]), /travelling with the party/, "trimmed memory falls back to a derived line");
  const raw = JSON.parse(JSON.stringify(g));
  delete raw.partyLog; delete raw.rescue; delete raw.ending;
  for (const a of raw.actors) delete a.fate;
  const back = S.cleanState(raw, world);
  assert.deepEqual(back.partyLog, []); assert.equal(back.rescue, null);
  assert.equal(back.ending, null); assert.equal(back.actors[1].fate, null);
  const junk = S.cleanState({ ...raw, partyLog: [{ kind: "nope", text: "x" }, { kind: "join", day: 99, who: "z", text: " ok " }],
    rescue: { until: -1 }, ending: { via: "moon", dog: 1 } }, world);
  assert.deepEqual(junk.partyLog, [{ day: 1, kind: "join", who: null, text: "ok" }]);
  assert.equal(junk.rescue, null); assert.deepEqual(junk.ending, { via: "signal", dog: false });
});

test("journal: party section, conduct read and turning points; lone journal has none", () => {
  const g = party();
  S.recordConduct(g, "promiseBroken");
  const text = Journal.journal({ g, world, mem: Mem.emptyMem() })
    .flatMap(b => b.items || [b.text]).join("\n");
  assert.match(text, /The party/);
  assert.match(text, /Mara — hp/);
  assert.match(text, /They read you as/);
  assert.match(text, /Party turning points/);
  assert.match(text, /Mara washed ashore with Hero/);
  const lone = Journal.journal({ g: S.newGame(world, { name: "Hero" }), world, mem: Mem.emptyMem() })
    .flatMap(b => b.items || [b.text]).join("\n");
  assert.ok(!/The party|turning points/.test(lone));
});

test("moments: companion death, takeover, joining and the boat are key moments", () => {
  const g = party(), before = { injury: 0, illness: 0, ...T.partySnapshot(g) };
  g.actors[2].hp = 0;
  assert.ok(T.moments(before, g, world, [[g.x, g.y]], T.startMarks(g, world)).list.includes("Ivo dies"));
  const h = party(), hb = { injury: 0, illness: 0, ...T.partySnapshot(h) };
  h.actors[0].hp = 0; S.promoteNext(h);
  const list = T.moments(hb, h, world, [[h.x, h.y]], T.startMarks(h, world)).list;
  assert.ok(list.includes("Hero dies") && list.includes("Mara takes over"), list.join());
  const j = party(), jb = { injury: 0, illness: 0, ...T.partySnapshot(j) };
  j.rescue = { until: 99, room: 2, x: j.x, y: j.y, via: "signal" };
  assert.ok(T.moments(jb, j, world, [[j.x, j.y]], T.startMarks(j, world)).list
    .some(m => /rescue boat/.test(m)));
});

test("endText: party ending names who boarded, stayed and died; lone text exact", () => {
  const g = party();
  g.actors[1].fate = "rescued"; g.actors[2].hp = 0; g.actors[2].deathCause = "starved";
  g.escaped = g.over = true; g.cause = "rescued";
  const text = T.endText(g);
  assert.match(text, /You are rescued!/);
  assert.match(text, /Mara boarded with you/);
  assert.match(text, /Ivo starved/);
  const left = party();
  left.actors[0].fate = "rescued"; left.escaped = left.over = true; left.cause = "rescued";
  assert.match(T.endText(left), /Mara and Ivo were left behind/);
  assert.equal(T.endText({ escaped: true, actors: [{}] }),
    "A ship answers your signal fires. You are rescued!");
  assert.equal(T.endText({ escaped: false, cause: "starved", actors: [{}] }, "permadeath"),
    "You did not survive: you starved. This castaway is gone for good.");
});

test("HUD party data: conduct line, reaction, rescue candidates and fate", () => {
  const g = party();
  g.actors[1].rel.grievance = 40; g.actors[1].rel.bond = 30;
  g.rescue = { until: g.time + 9, room: 2, x: g.x, y: g.y, via: "signal" };
  const hud = Hud.party(g);
  assert.match(hud.conductLine, /They read you as/);
  assert.match(hud.actors[1].reaction, /^Mara: "/);
  assert.equal(hud.rescue.room, 2); assert.equal(hud.rescue.ticksLeft, 9);
  assert.equal(hud.rescue.candidates.length, 3);
  assert.ok(hud.rescue.candidates.every(c => c.here));
  assert.ok(Hud.badges(g, world).some(b => /boat: room 2/.test(b.text)));
});
