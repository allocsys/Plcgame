import { test } from "node:test";
import assert from "node:assert/strict";
import Hud from "../../../engine/story/hud.js";
import Craft from "../../../engine/items/craft.js";
import Sv from "../../../engine/index.js";
import Turn from "../../../engine/story/turn.js";
const fresh = () => { const w = Sv.genWorld(1); return [Sv.newGame(w), w] };

test("meters: health then the four needs, with a low flag", () => {
  const [g] = fresh(), m = Hud.meters(g);
  assert.deepEqual(m.map(x => x.name), ["Health", "Hunger", "Thirst", "Warmth", "Energy"]);
  assert.ok(m.every(x => typeof x.icon == "string" && typeof x.pct == "number" && typeof x.text == "string"));
  assert.equal(m[0].text, g.hp + "/" + g.max);
  const hurt = Hud.meters(g, { ...Sv.vitals(g), hp: 2, hunger: 5 });
  assert.equal(hurt[0].low, true); assert.equal(hurt[1].low, true); assert.equal(hurt[2].low, false);
});

test("clock and sky follow the time of day and weather", () => {
  const [g] = fresh(), noon = Sv.DAY_LEN * 0 + 12, night = 23;
  assert.equal(Hud.clock(noon).night, Sv.isNight(noon)); assert.match(Hud.clock(noon).text, /^Day 1 · 18:00 · spring$/);
  assert.equal(Hud.clock(night).icon, Sv.isNight(night) ? "moon" : "sun");
  const s = Hud.sky(g, noon);
  assert.match(s.dark, /^\d\.\d\d$/); assert.equal(s.code in Sv.WEATHER, true);
  assert.equal(s.icon == null, s.code == "clear");
  assert.ok(Hud.sky(g, 3).dark > Hud.sky(g, 12).dark || Sv.daylight(3) == Sv.daylight(12), "darker at night");
});

test("badges list what is true of the castaway, danger first", () => {
  const [g] = fresh();
  assert.deepEqual(Hud.badges({ ...g, tools: { spear: null }, wet: 0, injury: 0, illness: 0, signalDays: [], worn: {} }).filter(b => b.icon == "bandage" || b.icon == "tools"), []);
  const b = Hud.badges({ ...g, tools: { spear: 20 }, injury: 2, illness: 1, wet: 80, signalDays: [1], worn: {} });
  const texts = b.map(x => x.text);
  assert.ok(texts.includes("1 tool") && texts.includes("injury: bad") && texts.includes("ill: queasy"));
  assert.ok(b.find(x => x.text == "injury: bad").cls == "bad" && !("cls" in b.find(x => x.text == "1 tool")));
  assert.ok(texts.indexOf("injury: bad") < texts.indexOf("1 tool"), "danger ahead of gear");
  assert.ok(texts.some(t => t.startsWith("1/")), "escape signals show as n/total");
});

test("badges stay capped and grouped in a rich late-game camp", () => {
  const [g, w] = fresh();
  const tools = Object.fromEntries(Object.keys(Sv.TOOLS).map(k => [k, Sv.TOOLS[k].uses]));
  const rich = { ...g, tools, raft: { x: g.x, y: g.y, hull: 85 }, mood: 68,
    effects: ["wellFed", "rested", "hopeful"].map(kind => ({ kind, until: g.time + 14 })),
    fires: [{ x: g.x, y: g.y, until: g.time + 18 }], gardens: [{ x: g.x, y: g.y, planted: g.time - 80, done: g.time - 4 }],
    stores: [{ x: g.x, y: g.y, food: { berries: [[4, g.time - 30, g.time - 20]] } }],
    traps: [{ x: g.x, y: g.y, kind: "snare" }, { x: g.x, y: g.y, kind: "fishtrap" }],
    water: { clean: 3, dirty: 2, risk: 2 } };
  const b = Hud.badges(rich, w), texts = b.map(x => x.text);
  assert.ok(b.length <= Hud.MAX_BADGES, "capped: " + texts.join(" | "));
  assert.equal(b.filter(x => x.icon == "tools").length, 1, "one gear badge, not one per tool");
  assert.ok(texts.some(t => t.startsWith(Object.keys(tools).length + " tools")), "gear badge counts the kit: " + texts.join(" | "));
  assert.ok(!texts.some(t => /spear \d|stone axe/.test(t)), "no individual tool badges");
  assert.ok(texts.includes("hopeful 14") && !texts.includes("mood: hopeful"), "same-name effect replaces the mood band");
  assert.ok(texts.includes("raft 85/100 · room 2") && !b.find(x => x.text == "raft 85/100 · room 2").cls, "a scratched raft is not an alarm");
  assert.ok(texts.some(t => t.includes("fire") && t.includes("garden ripe")), "camp state grouped");
  assert.ok(texts.some(t => t.includes("4 stored") && t.includes("2 traps set")), "stores and traps grouped");
  const battered = Hud.badges({ ...rich, raft: { x: g.x, y: g.y, hull: 30 } }, w);
  assert.equal(battered.find(x => x.text == "raft 30/100 · room 2").cls, "bad", "a hull under 40 warns");
  assert.ok(battered.findIndex(x => x.text == "raft 30/100 · room 2") < battered.findIndex(x => x.text == "hopeful 14"), "danger ahead of effects");
  const worn = Hud.badges({ ...rich, tools: { ...tools, line: 3 } }, w);
  const gear = worn.find(x => x.icon == "tools");
  assert.equal(gear.cls, "bad"); assert.match(gear.text, /fishing line 3$/, "the tool nearest breaking is named");
  const broken = Hud.badges({ ...rich, tools: { ...tools, spear: 0 } }, w).find(x => x.icon == "tools");
  assert.equal(broken.cls, "bad"); assert.match(broken.text, /^spear broken/);
  const everything = Hud.badges({ ...rich, injury: 2, illness: 2, wet: 80, signalDays: [1, 2],
    effects: ["wellFed", "rested", "hopeful", "inspired", "warmed", "lonely"].map(kind => ({ kind, until: g.time + 9 })) }, w);
  assert.equal(everything.length, Hud.MAX_BADGES);
  assert.match(everything.at(-1).text, /^\+\d+ more$/, "overflow is counted, not silently dropped");
});

test("location, peek and status lines", () => {
  const [g, w] = fresh();
  assert.match(Hud.location(g, w), /^[A-Z][a-z ]+ \(\d+,\d+\)$/);
  const log = [["n", "You wake."], ["you", "fish"], ["dice", "roll"]];
  assert.equal(Hud.peek(log, false, ""), "You wake.");
  assert.equal(Hud.peek(log, true, "Checking the view"), "Checking the view\u2026");
  assert.equal(Hud.peek(log, true, ""), "You wake.");
  assert.equal(Hud.peek([], false, ""), "");
  assert.equal(Hud.status({ busy: true, thinking: "", via: "x" }), "\u2726 The island stirs");
  assert.match(Hud.status({ locked: true }), /^Permadeath: this castaway is gone/);
  assert.match(Hud.status({ over: true }), /^Game over/);
  assert.equal(Hud.status({ permadeath: true, via: "m" }), "Permadeath \u00b7 via m");
  assert.equal(Hud.status({ via: "m" }), "via m");
  assert.equal(Hud.status({}), "");
});

test("craft options: costs come from the rules and enabled follows the pack", () => {
  const [g] = fresh();
  const none = Craft.options({ ...g, inv: { ...g.inv, wood: 0, leaves: 0, hides: 0, herbs: 0 } });
  assert.ok(none.every(o => typeof o.name == "string" && typeof o.icon == "string" && typeof o.enabled == "boolean"));
  const camp = o => o.find(x => x.name == "Campfire");
  assert.equal(camp(none).enabled, false); assert.equal(camp(none).cost, Sv.WOOD.fire + " wood");
  const rich = Craft.options({ ...g, inv: { ...g.inv, wood: 20 } });
  assert.equal(camp(rich).enabled, true); assert.equal(rich.find(x => x.name == "Shelter").enabled, true);
  const dressed = Craft.options({ ...g, gear: ["leafcloak"].filter(k => Sv.GARMENTS[k]), worn: { ...g.worn } });
  assert.equal(dressed.every(o => o.act), true);
  const worn = Craft.options(g).filter(o => o.act?.act == "strip");
  assert.equal(worn.length, Sv.SLOTS.filter(k => g.worn[k]).length);
});

test("the map scene and the gain popups are plain data", () => {
  const g = Turn.fresh(7).g;
  assert.deepEqual(Hud.scene(g).player, { x: g.x, y: g.y });
  const snap = { inv: { ...g.inv }, hp: g.hp }, item = Object.keys(g.inv)[0];
  g.inv[item] += 2; g.hp -= 3;
  assert.deepEqual(Hud.changes(g, snap).map(p => [p[0], p[1]]), [["+2", false], ["−3", true]]);
});

test("a finished step moves the player or adds what was built, without changing the old scene", () => {
  const sc = { player: { x: 1, y: 2 }, fires: [], shelters: [] };
  assert.deepEqual(Hud.after(sc, { kind: "walk", trail: [[1, 2], [3, 4]] }).player, { x: 3, y: 4 });
  assert.deepEqual(Hud.after(sc, { kind: "work", act: "fire", ok: true }).fires, [{ x: 1, y: 2 }]);
  assert.deepEqual(Hud.after(sc, { kind: "work", act: "signal", ok: true }).fires, [{ x: 1, y: 2, signal: true }], "a signal fire is marked for its smoke column");
  assert.deepEqual(Hud.after(sc, { kind: "work", act: "shelter", ok: true }).shelters, [[1, 2]]);
  assert.equal(Hud.after(sc, { kind: "work", act: "fire", ok: false }), sc);
  assert.deepEqual(sc, { player: { x: 1, y: 2 }, fires: [], shelters: [] });
});

test("pack groups into food, water, materials and gear", () => {
  const [base] = fresh(), g = { ...base, inv: { ...base.inv, fish: 2, wood: 3, flask: 1, torch: 1 } };
  const pack = Hud.pack(g);
  assert.deepEqual(pack.map(c => c.cat), ["food", "water", "materials", "gear"]);
  assert.equal(pack[0].n >= 2, true); assert.ok(pack[0].items.some(i => i.key === "fish"));
  assert.ok(pack[1].items.some(i => i.key === "flask"));
  assert.ok(pack[2].items.some(i => i.key === "wood"));
  assert.ok(pack[3].items.some(i => i.key === "torch"));
  const all = pack.flatMap(c => c.items.map(i => i.key));
  assert.equal(new Set(all).size, all.length, "every item in exactly one category");
  assert.equal(all.length, Object.keys(Sv.ITEMS).length, "no item lost");
});

test("craft entries carry a category, cost chips and what a locked one is missing", () => {
  const [g] = fresh();
  const none = Craft.options({ ...g, inv: { ...g.inv, wood: 1 } }), by = (o, n) => o.find(x => x.name == n);
  const camp = by(none, "Campfire");
  assert.equal(camp.cat, "Build"); assert.deepEqual(camp.chips, [Sv.WOOD.fire + " wood"]);
  assert.equal(camp.missing, "Needs " + (Sv.WOOD.fire - 1) + " more wood");
  assert.equal(by(Craft.options({ ...g, inv: { ...g.inv, wood: 20 } }), "Campfire").missing, "");
  assert.ok(none.every(o => ["Build", "Food and water", "Make", "Camp care"].includes(o.cat) && o.chips.length && (o.enabled ? o.missing == "" : o.missing)));
  assert.equal(by(none, "Cook").cat, "Food and water"); assert.equal(by(none, "Gather stones").cat, "Camp care");
});
