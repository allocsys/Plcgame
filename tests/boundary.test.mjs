// The layers stay separate: engine/ is rules and logic (no screen, no sound, no storage, no view code);
// view/ draws and plays; the app (app/, entered from game.js) wires the two. A new file must live in a layer.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";

const root = new URL("../", import.meta.url);
const files = dir => readdirSync(new URL(dir, root), { recursive: true }).filter(f => f.endsWith(".js"));
const read = p => readFileSync(new URL(p, root), "utf8");
const strip = s => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'`\\])\/\/.*$/gm, "$1"); // comments and prose do not count

// Browser-only names no engine file may use.
const BROWSER = /\b(document|window|navigator|localStorage|sessionStorage|requestAnimationFrame|AudioContext|HTMLElement|getElementById|querySelector|innerHTML|addEventListener)\b|createElement|\.getContext\(/;
const VIEW_GLOBALS = /\b(Icons|IsoView|Iso|Sfx|MapView|Playback|Feed|HudView|Panels|Dialogs)\./; // globals defined in view/
const VIEW_FILES = /["'`](\.\.?\/view\/|\.\/(icons|iso|isoview|sfx|map|playback|feed|panels|dialogs)\.js["'`])/;

test("engine code never touches the screen, sound or storage", () => {
  for (const f of files("engine/")) {
    const src = strip(read("engine/" + f));
    assert.doesNotMatch(src, BROWSER, `engine/${f} uses a browser API`);
  }
});

test("engine code never uses or loads view code", () => {
  for (const f of files("engine/")) {
    const src = strip(read("engine/" + f));
    assert.doesNotMatch(src, VIEW_GLOBALS, `engine/${f} uses a view global`);
    assert.doesNotMatch(src, VIEW_FILES, `engine/${f} requires a view file`);
  }
});

test("view code never reaches into the engine; the app passes it plain data", () => {
  for (const f of files("view/")) {
    const src = strip(read("view/" + f));
    assert.doesNotMatch(src, /\b(Survival|Turn|Intent|Planner|Actions|Conditions|Character|Memory|Router|Steps|Items)\./, `view/${f} reaches into the engine`);
    assert.doesNotMatch(src, /from\s*["'`]\.\.\/engine\//, `view/${f} imports an engine file`);
  }
});

test("every script lives in a layer (engine/, view/, app/) or is the app entry", () => {
  const top = readdirSync(root).filter(f => f.endsWith(".js"));
  assert.deepEqual(top.sort(), ["game.js"], "put new code in engine/, view/ or app/");
  assert.ok(files("app/").length > 0, "the app lives in app/");
});

test("index.html loads one module entry and every import stays in a layer", () => {
  const html = read("index.html");
  const srcs = [...html.matchAll(/<script[^>]*\bsrc="([^"]+)"/g)].map(m => m[1]);
  assert.deepEqual(srcs, ["game.js"], "one module entry; the import graph does the rest");
  assert.match(html, /<script type="module" src="game\.js"><\/script>/);
  // Dependencies point one way: engine and view only within their layer, app on top of both.
  const layerOf = (dir, f, spec) => {
    const parts = (dir + f).split("/").slice(0, -1);
    for (const p of spec.split("/")) { if (p === "..") parts.pop(); else if (p !== ".") parts.push(p); }
    return parts[0];
  };
  const allowed = { "engine/": ["engine"], "view/": ["view"], "app/": ["app", "engine", "view"] };
  for (const dir of Object.keys(allowed)) for (const f of files(dir))
    for (const m of strip(read(dir + f)).matchAll(/\b(?:import|export)\s[^"']*?from\s*["']([^"']+)["']|^\s*import\s*["']([^"']+)["']/gm)) {
      const spec = m[1] || m[2];
      if (spec.startsWith(".")) assert.ok(allowed[dir].includes(layerOf(dir, f, spec)), `${dir}${f} imports outside its layer: ${spec}`);
    }
  assert.match(read("game.js"), /import\s*["']\.\/app\/bootstrap\.js["']/, "the entry only loads the app");
});
