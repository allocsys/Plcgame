import test from "node:test";
import assert from "node:assert/strict";
import S from "../../../engine/index.js";
import I from "../../../engine/planning/intent.js";
import Craft from "../../../engine/items/craft.js";
import Iso from "../../../view/iso/iso.js";
import V from "../../../view/iso/isoview.js";

// Tent expansions (capacity 1 -> 2 -> 3, a lean-to wing each) and insulation
// (leaf-and-hide lining, then clay-daubed double walls) for shelter and hut.
const world = { rows: ["FFFFFFFFFFFF", "FFFFFFFFFFFF", "GGGGGGGGGGGG", "GGGGGGGGGGGG", "WWWWWWWWWWWW"],
  start: [2, 2], seed: 1 };
const party3 = () => S.newGame(world, { name: "Hero", bg: "castaway" },
  [{ name: "Mara", bg: "fisher" }, { name: "Ivo", bg: "hunter" }]);
const camp = (g, up) => { g.shelters = ["2,2"]; if (up) g.tentUp = { "2,2": up }; return g; };
const rich = g => (Object.assign(g.inv, { wood: 40, leaves: 40, clay: 20, hides: 5 }), g);
const act = (s, a) => S.doAct(s, world, a, () => 0.3);
const view = (g, i) => S.actorView(g, g.actors[i]);

test("capacity is real: sleepers past it sleep rough, in actor order", () => {
  const g = camp(party3());
  assert.equal(S.sheltered(g, world), true, "hero under the roof");
  assert.equal(S.sheltered(view(g, 1), world), false, "Mara is past capacity 1");
  assert.equal(S.shelterFull(view(g, 1)), true);
  camp(g, { cap: 2, ins: 0 });
  assert.equal(S.sheltered(view(g, 1), world), true, "cap 2 takes Mara");
  assert.equal(S.sheltered(view(g, 2), world), false, "Ivo still rough at cap 2");
  camp(g, { cap: 3, ins: 0 });
  assert.equal(S.sheltered(view(g, 2), world), true, "cap 3 takes the whole party");
  // Hut benefits stop at capacity too.
  const h = camp(party3(), { cap: 1, ins: 0 }); h.huts = ["2,2"];
  assert.equal(S.hutCover(h), true);
  assert.equal(S.hutCover(view(h, 1)), false, "no hut warmth past capacity");
  assert.equal(S.restQuality(view(h, 1), world), S.RATE.sleepRough, "rough rest past capacity");
  // The sleep message names it instead of silently sleeping rough.
  const r = act(view(camp(party3()), 1), "sleep");
  assert.match(r.msg, /full, so you sleep rough beside it — expand the tent/);
});

test("expand and insulate acts: costs paid, caps refused, no shelter refused", () => {
  const g = rich(camp(party3()));
  let r = act(g, "expand");
  assert.ok(r.ok, r.msg); assert.match(r.msg, /sleeps two/);
  assert.deepEqual(g.tentUp, { "2,2": { cap: 2, ins: 0 } });
  assert.equal(g.inv.wood, 37); assert.equal(g.inv.leaves, 37);
  r = act(g, "expand");
  assert.ok(r.ok, r.msg); assert.match(r.msg, /sleeps three/);
  assert.equal(g.inv.hides, 4, "third sleeper wants a hide");
  assert.match(act(g, "expand").msg, /already sleeps three/);
  r = act(g, "insulate");
  assert.ok(r.ok, r.msg); assert.match(r.msg, /line the shelter walls/);
  assert.deepEqual(g.tentUp, { "2,2": { cap: 3, ins: 1 } }, "insulation keeps capacity");
  r = act(g, "insulate");
  assert.ok(r.ok, r.msg); assert.match(r.msg, /daub the walls with clay/);
  assert.equal(g.inv.clay, 16);
  assert.match(act(g, "insulate").msg, /already clay-daubed/);
  const bare = rich(party3());
  assert.match(act(bare, "expand").msg, /no shelter here to expand/);
  assert.match(act(bare, "insulate").msg, /no shelter here to insulate/);
  const poor = camp(party3());
  assert.match(act(poor, "expand").msg, /wants 3 wood and 3 leaves/);
  // Hut expands and insulates the same way.
  const h = rich(camp(party3())); h.huts = ["2,2"];
  assert.match(act(h, "expand").msg, /wing against the hut/);
  assert.match(act(h, "insulate").msg, /line the hut walls/);
});

test("intent and craft panel offer expand and insulate", () => {
  const short = p => p && p.steps.map(s => s.act).join(" ");
  for (const [text, want] of [["expand the tent", "expand"], ["make the shelter bigger", "expand"],
    ["add a wing to the hut", "expand"], ["insulate the shelter", "insulate"],
    ["line the tent walls", "insulate"], ["expand the raft", "enlarge"]])
    assert.equal(short(I.parse(text)), want, text);
  const g = rich(camp(party3()));
  const opts = Craft.options(g);
  assert.equal(opts.find(o => o.act === "expand").enabled, true);
  assert.equal(opts.find(o => o.act === "insulate").enabled, true);
  camp(g, { cap: 3, ins: 2 });
  const maxed = Craft.options(g);
  assert.equal(maxed.find(o => o.act === "expand").enabled, false, "maxed tent not offered");
  assert.equal(maxed.find(o => o.act === "insulate").enabled, false);
});

test("insulation numbers: cold kept out, wet chill, rest, predators", () => {
  const g = camp(party3());
  assert.equal(S.coverKeeps(g, world), 0.4);
  camp(g, { cap: 1, ins: 1 }); assert.ok(Math.abs(S.coverKeeps(g, world) - 0.3) < 1e-9);
  camp(g, { cap: 1, ins: 2 }); assert.ok(Math.abs(S.coverKeeps(g, world) - 0.22) < 1e-9);
  g.huts = ["2,2"];
  assert.ok(Math.abs(S.coverKeeps(g, world) - 0.11) < 1e-9, "insulated hut keeps 11% of the cold");
  assert.equal(S.wetChillShare(g, world), 0.15);
  camp(g, { cap: 1, ins: 0 }); g.huts = [];
  assert.equal(S.wetChillShare(g, world), 0.5);
  assert.equal(S.restQuality(g, world), 1);
  camp(g, { cap: 1, ins: 2 });
  assert.ok(Math.abs(S.restQuality(g, world) - 1.1) < 1e-9, "+0.05 rest per insulation level");
  g.beds = ["2,2"]; g.huts = ["2,2"];
  assert.ok(Math.abs(S.restQuality(g, world) - 1.4) < 1e-9, "hut + bed + insulation caps at 1.4");
  // Predators: lined walls smell less of sleeper.
  const p0 = camp(party3()); p0.time = 24 * 4 + 18;
  const p2 = camp(party3(), { cap: 1, ins: 2 }); p2.time = p0.time;
  assert.ok(S.predatorRisk(p2, world) < S.predatorRisk(p0, world), "insulation cuts predator risk");
  assert.ok(Math.abs(S.predatorRisk(p2, world) / S.predatorRisk(p0, world) - 0.8) < 1e-9);
});

test("planner expands the standing tent instead of a duplicate shelter", () => {
  const g = camp(party3());
  Object.assign(g.actors[1].inv, { wood: 10, leaves: 10 });
  g.actors[1].stance = "work";
  const cand = S.candidatesFor(g, g.actors[1], world);
  const expand = cand.find(c => c.act === "expand");
  assert.ok(expand, "work companion proposes expansion: " + cand.map(c => c.act).join(","));
  assert.match(expand.reason, /tent sleeps 1, the party is 3/);
  // Camp sense: ordering a second shelter redirects to the wing.
  const dup = S.campDuplicate(g, g.actors[1], "shelter");
  assert.equal(dup.act, "expand");
  assert.match(dup.why, /add a wing/);
  // A tent that already sleeps the party is not expanded again.
  camp(g, { cap: 3, ins: 0 });
  assert.ok(!S.candidatesFor(g, g.actors[1], world).some(c => c.act === "expand"));
});

test("old saves default to capacity 1, insulation 0; junk is clamped away", () => {
  const g = camp(party3(), { cap: 3, ins: 2 });
  const raw = JSON.parse(JSON.stringify(g)); delete raw.tentUp;
  const loaded = S.cleanState(raw, world);
  assert.deepEqual(loaded.tentUp, {});
  assert.equal(S.tentCapAt(loaded, 2, 2), 1);
  assert.equal(S.tentInsAt(loaded, 2, 2), 0);
  const junk = JSON.parse(JSON.stringify(g));
  junk.tentUp = { "2,2": { cap: 99, ins: -4 }, "9,9": { cap: 3, ins: 2 }, "3,3": "x" };
  assert.deepEqual(S.cleanState(junk, world).tentUp, { "2,2": { cap: 3, ins: 0 } },
    "clamped, and upgrades off a shelter tile dropped");
  const kept = S.cleanState(JSON.parse(JSON.stringify(g)), world);
  assert.deepEqual(kept.tentUp, { "2,2": { cap: 3, ins: 2 } }, "upgrades survive a save round-trip");
});

// Recording canvas stand-in, as in the iso view tests.
function rec() {
  const log = [], x = { fills: [], log };
  for (const m of ["beginPath", "closePath", "stroke", "save", "restore", "ellipse", "drawImage", "setTransform", "clearRect"]) x[m] = () => log.push(m);
  x.fillRect = () => log.push("rect");
  x.moveTo = (a, b) => log.push("m" + a + "," + b);
  x.lineTo = (a, b) => log.push("l" + a + "," + b);
  x.fill = () => { x.fills.push(x.fillStyle); log.push("f" + x.fillStyle) };
  return x;
}
const scene = o => {
  const rows = Array(7).fill("GGGGGGG"), v = Iso.view(7, 7, { lift: 34 }), x = rec();
  V.drawScene(x, v, rows, { player: { x: 0, y: 0 }, time: 1, ...o });
  return x;
};

test("painter draws wings and insulation; cache key follows upgrades", () => {
  const base = scene({ shelters: [[3, 3, 1, 0]] });
  const wing = scene({ shelters: [[3, 3, 2, 0]] });
  const wings = scene({ shelters: [[3, 3, 3, 0]] });
  assert.ok(wing.fills.length > base.fills.length, "cap 2 paints a wing");
  assert.ok(wings.fills.length > wing.fills.length, "cap 3 paints both wings");
  const lined = scene({ shelters: [[3, 3, 1, 1]] });
  const daubed = scene({ shelters: [[3, 3, 1, 2]] });
  assert.ok(lined.fills.includes("rgba(146,104,66,.85)"), "hide panels painted");
  assert.ok(daubed.fills.includes("rgba(164,113,79,.9)"), "clay daub painted");
  const hutBase = scene({ shelters: [[3, 3, 1, 0]], huts: [[3, 3, 1, 0]] });
  const hutFull = scene({ shelters: [[3, 3, 3, 2]], huts: [[3, 3, 3, 2]] });
  assert.ok(hutFull.fills.length > hutBase.fills.length, "hut annexes + daub painted");
  assert.ok(hutFull.fills.includes("rgba(164,113,79,.92)"));
  // Static cache: same scene reuses bands, an upgrade rebuilds them.
  const made = [];
  const makeCanvas = (w, h) => { const cv = { width: w, height: h, ctx: rec() }; cv.getContext = () => cv.ctx; made.push(cv); return cv };
  const cache = {}, rows = Array(7).fill("GGGGGGG"), v = Iso.view(7, 7, { lift: 34 });
  const draw = o => V.drawScene(rec(), v, rows, { player: { x: 0, y: 0 }, time: 1, cache, makeCanvas, ...o });
  draw({ shelters: [[3, 3, 1, 0]] });
  const bands = made.length;
  draw({ shelters: [[3, 3, 1, 0]] });
  assert.equal(made.length, bands, "unchanged tent reuses static bands");
  draw({ shelters: [[3, 3, 2, 0]] });
  assert.ok(made.length > bands, "expansion rebuilds static bands");
  const bands2 = made.length;
  draw({ shelters: [[3, 3, 2, 1]] });
  assert.ok(made.length > bands2, "insulation rebuilds static bands");
});
