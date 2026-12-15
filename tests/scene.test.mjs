import test from "node:test";
import assert from "node:assert/strict";
import { buildTile, buildWorld } from "../scene.js";

test("every biome code builds a non-empty tile", () => {
  for (const c of "VRFHMCWT") assert.ok(buildTile(c).children.length > 0, c);
});

test("tiles are deterministic for the same seed", () => {
  const a = buildTile("F", 5), b = buildTile("F", 5);
  assert.deepEqual(a.children.map(m => m.position.toArray()), b.children.map(m => m.position.toArray()));
});

test("world has one centred tile per grid cell", () => {
  const G = ["FFHHHC", "FRRMHH", "WRVRFF", "WWRFTH", "WFFMFH", "WWFFCH"];
  const w = buildWorld(G);
  assert.equal(w.children.length, 36);
  assert.equal(w.children[0].position.x, -2.5);
});
