import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";

const require = createRequire(import.meta.url);
const Icons = require("../view/icons.js");
const read = f => readFileSync(new URL("../" + f, import.meta.url), "utf8");

test("every icon has well-formed path data that starts inside the 24x24 box", () => {
  assert.ok(Icons.names.length >= 20);
  for (const n of Icons.names) {
    const ps = Icons.paths(n);
    assert.ok(ps.length >= 1, n);
    for (const d of ps) {
      assert.match(d, /^M-?[\d.]+[ ,]-?[\d.]+/, n + ": starts with a move");
      assert.match(d, /^[MmLlHhVvCcSsQqTtAaZz\d\s.,-]+$/, n + ": only path characters");
      const [, x, y] = /^M(-?[\d.]+)[ ,](-?[\d.]+)/.exec(d);
      assert.ok(x >= 0 && x <= 24 && y >= 0 && y <= 24, n + ": start point in the box");
    }
  }
});

test("markup is a line icon that takes its colour from the page", () => {
  const m = Icons.markup("heart", "big");
  assert.match(m, /^<svg class="ic ic-heart big"/);
  assert.match(m, /stroke="currentColor"/);
  assert.match(m, /viewBox="0 0 24 24"/);
  assert.match(m, /aria-hidden="true"/);
  assert.equal((Icons.markup("gear").match(/<path /g) || []).length, Icons.paths("gear").length);
  assert.equal(Icons.markup("nope"), "");
  assert.equal(Icons.has("nope"), false);
  assert.equal(Icons.has("constructor"), false, "inherited keys are not icons");
});

test("every icon name the UI uses exists", () => {
  const html = read("index.html"), js = ["game.js", "engine/hud.js", "engine/craft.js"].map(read).join("\n"), used = new Set(["moon", "sun"]); // the clock icons are picked by hud.js
  for (const m of html.matchAll(/data-icon="([a-z]+)"/g)) used.add(m[1]);
  for (const m of js.matchAll(/Icons\.el\("([a-z]+)"/g)) used.add(m[1]);
  for (const it of Object.values(createRequire(import.meta.url)("../engine/items.js"))) used.add(it.icon);
  for (const t of js.matchAll(/const (?:NEEDS|ITEMS) = (\[[\s\S]*?\]\]);/g)) for (const m of t[1].matchAll(/\["[a-z]+", "([a-z]+)", "[^"]+"\]/g)) used.add(m[1]);
  for (const m of js.matchAll(/icon: "([a-z]+)"/g)) used.add(m[1]); // recipes
  for (const m of js.matchAll(/\b(?:meter|slot|badge|b)\("([a-z]+)"/g)) used.add(m[1]);
  for (const m of js.matchAll(/icon: "([a-z]+)", name/g)) used.add(m[1]); // the health meter
  assert.ok(used.size >= 20, "found the icon names: " + used.size);
  for (const n of used) assert.ok(Icons.has(n), "missing icon: " + n);
});

test("no emoji or pictograph is left in the UI source", () => {
  const bad = code => code >= 0xD800 && code <= 0xDFFF || code >= 0x1F000 || code >= 0x2600 && code <= 0x27BF && code != 0x2726;
  for (const f of ["index.html", "game.js"]) {
    const src = read(f);
    for (const m of src.matchAll(/\\u([0-9a-fA-F]{4})/g)) assert.ok(!bad(parseInt(m[1], 16)), f + ": \\u" + m[1]);
    for (const m of src.matchAll(/&#(\d+);/g)) assert.ok(!bad(+m[1]), f + ": &#" + m[1]);
    for (const ch of src) assert.ok(!bad(ch.codePointAt(0)), f + ": raw U+" + ch.codePointAt(0).toString(16));
  }
});

test("index.html loads view/icons.js before game.js", () => {
  const html = read("index.html");
  assert.ok(html.indexOf('src="view/icons.js"') > 0 && html.indexOf('src="view/icons.js"') < html.indexOf('src="game.js"'));
});

test("every weather has an icon, and the page has the overlay and styles for it", () => {
  const Sv = require("../engine/survival.js"), css = read("view/style.css");
  for (const [k, w] of Object.entries(Sv.WEATHER)) {
    assert.ok(Icons.has(w.icon), k + ": icon " + w.icon);
    assert.ok(Icons.markup(w.icon).includes("<path"), k);
    if (k !== "clear") assert.ok(css.includes("body.wx-" + k + " .wx"), k + ": overlay style");
  }
  assert.match(read("index.html"), /id="wx"[^>]*aria-hidden="true"/);
  assert.match(read("view/hud.js"), /classList\.toggle\("wx-" \+ \w+/);
  assert.match(css, /@media \(prefers-reduced-motion:reduce\)\{body:not\(\.motion-on\) \.wx::before\{display:none\}\}/);
});
