import test from "node:test";
import assert from "node:assert/strict";
import Sv from "../../engine/index.js";
import Turn from "../../engine/story/turn.js";
import Hud from "../../engine/story/hud.js";
import Icons from "../../view/icons.js";
import { ACT_LABEL } from "../../engine/planning/party.js";
import { GROUP_PROPOSALS, PROPOSALS, WORK_ORDERS, RATIONS, arrivalLine, boardLabel, chips, colourFor, defaultBoard, hasPartyChrome, needRows, outcomeLine, pickLabel, proposalLabel, relationRows, rescueRows, toggleBoard, togglePick } from "../../view/ui/party-model.js";

// Companion C5 UI-adjacent logic: picker limits, party view-model, dialogue
// wording, and the engine data the UI draws (Hud.party / Hud.scene / fresh).

test("picker selection caps at two, deselect frees a slot, solo is empty", () => {
  let sel = [];
  sel = togglePick(sel, 0); sel = togglePick(sel, 2);
  assert.deepEqual(sel, [0, 2]);
  assert.deepEqual(togglePick(sel, 1), [0, 2], "a third pick at the cap is a no-op");
  assert.deepEqual(togglePick(sel, 0), [2], "tapping a chosen face unpicks it");
  assert.deepEqual(togglePick([2], 2), [], "solo is always reachable");
  const cards = [{ name: "Mara" }, { name: "Ivo" }, { name: "Sana" }];
  assert.equal(pickLabel(cards, []), "Start solo");
  assert.equal(pickLabel(cards, [0]), "Start with Mara");
  assert.equal(pickLabel(cards, [0, 2]), "Start with Mara & Sana");
});

test("the same seed offers the same pool, and fresh() starts with the picks", () => {
  const pool = Sv.candidatePool(12345);
  assert.equal(pool.length, 4);
  assert.deepEqual(Sv.candidatePool(12345).map(c => c.name), pool.map(c => c.name), "reloads show the same faces");
  const picks = Sv.pickCandidates(pool, [0, 2]);
  const S = Turn.fresh(12345, { name: "Joe" }, { party: picks });
  assert.equal(S.g.actors.length, 3);
  assert.deepEqual(S.g.actors.slice(1).map(a => a.char.name), picks.map(c => c.name));
  assert.equal(Turn.fresh(12345, { name: "Joe" }).g.actors.length, 1, "no picks, lone hero");
  assert.equal(Sv.pickCandidates(pool, [0, 1, 2]), null, "engine still enforces the pick cap");
});

test("party view-model: lone hero has no chrome, companions and newcomer chip", () => {
  const solo = Turn.fresh(7, { name: "Joe" });
  assert.deepEqual(chips(Hud.party(solo.g)), []);
  assert.equal(hasPartyChrome(Hud.party(solo.g)), false);
  assert.deepEqual(Hud.scene(solo.g, solo.world).actors, []);
  assert.equal(Hud.scene(solo.g, solo.world).newcomer, null);

  const S = Turn.fresh(7, { name: "Joe" }, { party: Sv.candidatePool(7).slice(0, 2) });
  S.g.actors[1].task = { act: "fish", reason: "hungry" };
  const data = Hud.party(S.g), list = chips(data);
  assert.equal(list.length, 2);
  assert.match(list[0].taskText, /hungry/, "task and reason ride the chip");
  assert.doesNotMatch(list[0].taskText, /hungry.*hungry/, "the reason is never doubled");
  assert.equal(list[0].colour, colourFor(S.g.actors[1].id));
  assert.notEqual(list[0].colour, list[1].colour, "companions read distinctly");
  assert.equal(typeof data.conduct, "string", "conduct is a label, not a raw number");
  assert.ok(RATIONS.some(r => r.key === data.ration));
  const scene = Hud.scene(S.g, S.world);
  assert.equal(scene.actors.length, 2);
  assert.equal(scene.actors[0].act, "fish", "the map poses a companion by their task");

  S.g.newcomer = { kind: "ashore", char: Sv.candidatePool(9)[0], x: S.g.x, y: S.g.y, arrivedAt: 0, leavesAt: 48, rel: null };
  const withNew = chips(Hud.party(S.g));
  assert.equal(withNew.length, 3);
  assert.equal(withNew[2].newcomer, true);
  assert.equal(Hud.scene(S.g, S.world).newcomer.name, S.g.newcomer.char.name);
  assert.match(arrivalLine("ashore", "Mara"), /washed ashore/);
});

test("actor sheet rows: needs flagged low, relation labelled, hero has none", () => {
  const S = Turn.fresh(11, { name: "Joe" }, { party: Sv.candidatePool(11).slice(0, 1) });
  S.g.actors[1].hunger = 12;
  const [hero, mate] = Hud.party(S.g).actors;
  assert.equal(needRows(mate)[0].label, "Health");
  assert.equal(needRows(mate).find(r => r.label === "Hunger").low, true);
  assert.deepEqual(relationRows(hero), []);
  const rows = relationRows(mate);
  assert.ok(rows.some(r => r.label === "Bond" && /\(/.test(r.text)));
  assert.ok(rows.some(r => r.label === "Stance"));
  assert.ok(mate.char && mate.pack && mate.needs, "sheet data travels with the actor");
});

test("dialogue wording: proposals, counters and outcomes read plainly", () => {
  assert.deepEqual(PROPOSALS.map(p => p.key), ["follow", "work", "guard", "rest", "share", "split"]);
  for (const p of PROPOSALS) {
    assert.ok(Icons.has(p.icon), "proposal icon exists: " + p.icon);
    assert.ok(Sv.makeProposal(p.proposal.kind, p.proposal), "engine accepts the proposal: " + p.key);
  }
  for (const icon of ["party", "talk", "follow", "guard", "share"]) assert.ok(Icons.has(icon), icon);
  assert.equal(proposalLabel({ kind: "rest" }), "rest first");
  assert.equal(proposalLabel({ kind: "stance", stance: "guard" }), "guard the camp");
  assert.match(outcomeLine("Mara", { outcome: "accept", reasons: [] }), /Mara agrees/);
  assert.match(outcomeLine("Mara", { outcome: "counter", counter: { kind: "feed" }, reasons: ["they are wary"] }),
    /counters: eat first.*wary/);
  assert.match(outcomeLine("Mara", { outcome: "refuse", reasons: [] }), /refuses/);
  assert.match(outcomeLine("Mara", { outcome: "full" }), /party is full/);
});

test("rescue boarding model: default boards who is here up to room, leaving is deliberate", () => {
  const party = { rescue: { room: 2, ticksLeft: 9, candidates: [
    { id: 0, name: "Hero", hero: true, here: true, dist: 0 },
    { id: 1, name: "Mara", hero: false, here: true, dist: 1 },
    { id: 2, name: "Ivo", hero: false, here: false, dist: 7 } ] },
    actors: [], newcomer: null };
  assert.deepEqual(defaultBoard(party), [0, 1]);
  assert.deepEqual(toggleBoard([0, 1], 2, 2), [0, 1], "room caps the selection");
  assert.deepEqual(toggleBoard([0, 1], 1, 2), [0], "tap again to leave them");
  assert.match(boardLabel(party, [0, 1]), /Board: Hero & Mara — leave Ivo/);
  assert.match(rescueRows(party, [0])[2].note, /7 tiles away/);
  const chip = chips(party)[0];
  assert.ok(chip.rescue && /room for 2/.test(chip.taskText), "the boat is a strip chip");
  assert.match(outcomeLine("Mara", { outcome: "refuse", reasons: [], reaction: 'Mara: "Equal shares."' }),
    /refuses.*Equal shares/, "dialogue outcome carries the reaction line");
});

test("raft departure and crisis model: capacity, supplies, choices, chip", async () => {
  const { crisisChoices, defaultRaftBoard, raftLaunchLabel, raftRows, SUPPLY_CHOICES } =
    await import("../../view/ui/party-model.js");
  const party = { raft: { capacity: 2, hull: 90, odds: 0.6, weather: "calm", candidates: [
      { id: 0, name: "Hero", hero: true, here: true, dist: 0, food: 4, water: 4, bondLabel: null },
      { id: 1, name: "Mara", hero: false, here: true, dist: 1, food: 2, water: 1, bondLabel: "close" },
      { id: 2, name: "Ivo", hero: false, here: false, dist: 6, food: 0, water: 0, bondLabel: "wary" } ] },
    crisis: { kind: "desertion", stage: "warning", actorId: 1, name: "Mara", ticksLeft: 40 },
    actors: [], newcomer: null, rescue: null };
  assert.deepEqual(defaultRaftBoard(party), [0, 1], "hero first, room for two");
  assert.match(raftRows(party, [0, 1])[2].note, /6 tiles from the raft/);
  assert.match(raftLaunchLabel(party, [0, 1]), /Launch: Hero & Mara — leave Ivo/);
  assert.deepEqual(SUPPLY_CHOICES.map(c => c.value), [0, 2, 4]);
  assert.deepEqual(crisisChoices(party).map(c => c.id), ["confront", "share", "letGo", "later"]);
  const chip = chips(party)[0];
  assert.ok(chip.crisis && /may desert · 40h/.test(chip.taskText), "crisis is a strip chip");
});

test("#172 cardFor reads nested sheet stats and flat char stats alike", async () => {
  const { cardFor } = await import("../../app/party-data.js");
  const sheet = { name: "Mara", age: 34, bg: "fisher", traits: [],
    stats: { int: 5, intuition: 4, strength: 2, endurance: 4, dex: 3, will: 1 } };
  assert.deepEqual(cardFor(sheet).stats.map(([, v]) => v), [5, 4, 2, 4, 3, 1],
    "Hud sheet shape (stats nested) shows real stats, not all 3s");
  const flat = { name: "Ivo", age: 41, bg: "fisher", traits: [],
    int: 2, intuition: 3, strength: 4, endurance: 4, dex: 2, will: 3 };
  assert.deepEqual(cardFor(flat).stats.map(([, v]) => v), [2, 3, 4, 4, 2, 3],
    "raw char shape (stats flat) still works");
  // The joined arrival card is the real companion, age/background/stats intact.
  const S = Turn.fresh(7, { name: "Joe" });
  S.g.newcomer = { kind: "wreck", char: { ...flat }, x: S.g.x, y: S.g.y, arrivedAt: 0, leavesAt: 48, rel: null };
  const res = Sv.offerJoin(S.g, () => 0);
  assert.equal(res.outcome, "accept");
  const card = cardFor(res.actor.char);
  assert.equal(card.age, 41); assert.equal(card.name, "Ivo");
  assert.deepEqual(card.stats.map(([, v]) => v), [2, 3, 4, 4, 2, 3], "no fake age-30 all-3s card");
});

test("#186 rescued/deserted companions are not commandable companions", async () => {
  const { companionsOf } = await import("../../app/party-data.js");
  const S = Turn.fresh(7, { name: "Joe" }, { party: Sv.candidatePool(7).slice(0, 2) });
  assert.equal(companionsOf(S.g).length, 2);
  S.g.actors[1].fate = "rescued"; // sailed away, hp intact
  assert.deepEqual(companionsOf(S.g).map(a => a.id), [S.g.actors[2].id],
    "a rescued companion is no longer listed for orders");
  S.g.actors[2].fate = "deserted";
  assert.deepEqual(companionsOf(S.g), []);
});

test("#171 party controls are off while busy or game over; #168 wait wording", async () => {
  const { controlsOff } = await import("../../view/ui/party-model.js");
  assert.equal(controlsOff(false, false), false);
  assert.equal(controlsOff(true, false), true, "busy (playback/AI wait) disables party buttons");
  assert.equal(controlsOff(false, true), true, "game over disables party buttons");
  assert.match(outcomeLine("Mara", { outcome: "wait" }), /moment|later/i,
    "the same-tick wait reads plainly");
  // Hud flags who was just refused, so the view can disable repeat asks.
  const S = Turn.fresh(7, { name: "Joe" }, { party: Sv.candidatePool(7).slice(0, 1) });
  Sv.persuade(S.g, S.g.actors[1], Sv.makeProposal("split"), () => 0.999);
  assert.equal(Hud.party(S.g).actors[1].askWait, true, "refused this tick: askWait on the sheet data");
  S.g.time += 1;
  assert.equal(Hud.party(S.g).actors[1].askWait, false, "a tick later the ask is open again");
});

test("delegation UI: every work order is a real, labelled act the engine accepts", () => {
  const orders = WORK_ORDERS.flatMap(g => g.orders);
  assert.equal(new Set(orders.map(o => o.key)).size, orders.length);
  for (const o of orders) {
    const p = Sv.makeProposal(o.proposal.kind, o.proposal);
    assert.equal(p.act, o.key);
    assert.ok(ACT_LABEL[o.key], o.key + " is a companion act");
    assert.equal(proposalLabel(p), o.label.toLowerCase());
  }
  assert.ok(!GROUP_PROPOSALS.some(p => p.key === "share"), "sharing is one-to-one");
});
