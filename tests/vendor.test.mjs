import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const url = new URL("../vendor/three.module.min.js", import.meta.url);
const entry = readFileSync(new URL("../vendor/three-entry.js", import.meta.url), "utf8");

test("vendored three.js exports every name listed in three-entry.js", async () => {
  const names = entry.match(/export\s*\{([\s\S]*?)\}/)[1].split(",").map(s => s.trim()).filter(Boolean);
  assert.ok(names.length > 30, "entry lists the expected classes");
  const T = await import(url.href);
  const missing = names.filter(n => !(n in T));
  assert.deepEqual(missing, []);
});

test("vendored three.js can build a scene graph without a DOM", async () => {
  const T = await import(url.href);
  const s = new T.Scene();
  s.add(new T.Mesh(new T.BoxGeometry(1, 1, 1), new T.MeshStandardMaterial({ color: 0xff0000 })));
  assert.equal(s.children.length, 1);
});
