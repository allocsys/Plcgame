// Day and night must read differently (todo #17).
import assert from "node:assert/strict";
import { test } from "node:test";
import { skyTint } from "../../src/render/weather.ts";

function alphaOf(tint: string | null): number {
  if (!tint) return 0;
  const m = /^rgba\((\d+),(\d+),(\d+),([\d.]+)\)$/.exec(tint);
  assert.ok(m, `rgba tint, got ${tint}`);
  return Number(m[4]);
}

test("midnight is much darker than noon and bluer", () => {
  const noon = skyTint("clear", "spring", 0, 0);
  const night = skyTint("clear", "spring", 1, 0);
  assert.ok(alphaOf(night) >= 0.5, "night tint is heavy");
  assert.ok(alphaOf(night) > alphaOf(noon) + 0.4, "night far darker than noon");
  const [, , b] = (night as string).match(/\d+/g)!.map(Number);
  assert.ok((b as number) > 20, "night stays blue, not black");
});

test("dusk sits between noon and night", () => {
  const dusk = alphaOf(skyTint("clear", "spring", 0.5, 0));
  assert.ok(dusk > alphaOf(skyTint("clear", "spring", 0, 0)));
  assert.ok(dusk < alphaOf(skyTint("clear", "spring", 1, 0)));
});
