import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url), Hud = require("../engine/hud.js"), Craft = require("../engine/craft.js"), Sv = require("../engine/survival.js");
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
  assert.equal(Hud.clock(noon).night, Sv.isNight(noon)); assert.match(Hud.clock(noon).text, /^Day 1 · 12:00$/);
  assert.equal(Hud.clock(night).icon, Sv.isNight(night) ? "moon" : "sun");
  const s = Hud.sky(g, noon);
  assert.match(s.dark, /^\d\.\d\d$/); assert.equal(s.code in Sv.WEATHER, true);
  assert.equal(s.icon == null, s.code == "clear");
  assert.ok(Hud.sky(g, 3).dark > Hud.sky(g, 12).dark || Sv.daylight(3) == Sv.daylight(12), "darker at night");
});

test("badges list what is true of the castaway, in a stable order", () => {
  const [g] = fresh();
  assert.deepEqual(Hud.badges({ ...g, tools: { spear: null }, wet: 0, injury: 0, illness: 0, signalDays: [], worn: {} }).filter(b => b.icon == "bandage" || b.icon == "tools"), []);
  const b = Hud.badges({ ...g, tools: { spear: 20 }, injury: 2, illness: 1, wet: 80, signalDays: [1] });
  const texts = b.map(x => x.text);
  assert.ok(texts.includes("spear 20") && texts.includes("injury: bad") && texts.includes("ill: mild"));
  assert.ok(b.find(x => x.text == "injury: bad").cls == "bad" && !("cls" in b.find(x => x.text == "spear 20")));
  assert.ok(texts.indexOf("spear 20") < texts.indexOf("injury: bad"));
  assert.ok(texts.some(t => t.startsWith("1/")), "escape signals show as n/total");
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
  const g = require("../engine/turn.js").fresh(7).g;
  assert.deepEqual(Hud.scene(g).player, { x: g.x, y: g.y });
  const snap = { inv: { ...g.inv }, hp: g.hp }, item = Object.keys(g.inv)[0];
  g.inv[item] += 2; g.hp -= 3;
  assert.deepEqual(Hud.changes(g, snap).map(p => [p[0], p[1]]), [["+2", false], ["−3", true]]);
});

test("a finished step moves the player or adds what was built, without changing the old scene", () => {
  const sc = { player: { x: 1, y: 2 }, fires: [], shelters: [] };
  assert.deepEqual(Hud.after(sc, { kind: "walk", trail: [[1, 2], [3, 4]] }).player, { x: 3, y: 4 });
  for (const act of ["fire", "signal"]) assert.deepEqual(Hud.after(sc, { kind: "work", act, ok: true }).fires, [{ x: 1, y: 2 }]);
  assert.deepEqual(Hud.after(sc, { kind: "work", act: "shelter", ok: true }).shelters, [[1, 2]]);
  assert.equal(Hud.after(sc, { kind: "work", act: "fire", ok: false }), sc);
  assert.deepEqual(sc, { player: { x: 1, y: 2 }, fires: [], shelters: [] });
});
