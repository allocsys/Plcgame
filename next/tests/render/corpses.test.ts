// WORLD-1: the hunted die on screen. A landed hunt (completed, not also
// failed) shows the animal toppling onto its side and fading where it stood
// the frame before; failed hunts, other acts and untracked animals show
// nothing. Render-side only.
import assert from "node:assert/strict";
import { test } from "node:test";
import { animalAct } from "../../src/rules/animals.ts";
import {
  Corpses, DEATH_S, deathAlpha, deathAngle, killedTargets,
} from "../../src/render/corpses.ts";
import { view } from "../../src/render/iso.ts";
import type { SimEvent } from "../../src/sim/events.ts";
import { createState } from "../../src/sim/state.ts";
import type { SimState } from "../../src/sim/state.ts";

const done = (actor: number, action: string, target: number | null): SimEvent =>
  ({ type: "actionCompleted", actor, action, target } as SimEvent);
const failed = (actor: number, action: string, target: number | null): SimEvent =>
  ({ type: "actionFailed", actor, action, target, reason: "x" } as SimEvent);

function prey(state: SimState) {
  const found = state.entities.find((e) => e.kind === "animal" && e.species && animalAct(e.species) === "hunt");
  if (!found) throw new Error("no huntable animal on this island");
  return found;
}

const ctx = (): CanvasRenderingContext2D =>
  new Proxy({ createLinearGradient: () => ({ addColorStop: () => undefined }) } as Record<string, unknown>,
    { get: (t, p) => (p in t ? t[p as string] : () => undefined), set: () => true }) as unknown as CanvasRenderingContext2D;

test("killedTargets: a hunt that completed without failing is a kill", () => {
  assert.deepEqual(killedTargets([done(1, "hunt", 7)]), [7]);
  assert.deepEqual(killedTargets([done(1, "hunt", 7), failed(1, "hunt", 7)]), [], "a miss completes too, but fails");
  assert.deepEqual(killedTargets([done(1, "hunt", 7), failed(2, "hunt", 9)]), [7], "another actor's miss does not count");
  assert.deepEqual(killedTargets([done(1, "fish", 7), done(1, "hunt", null)]), []);
});

test("death: topples fast to its side, lies still, fades out at the end", () => {
  assert.equal(deathAngle(0, 1), 0);
  assert.ok(deathAngle(0.05, 1) > 0 && deathAngle(0.05, 1) < deathAngle(0.16, 1));
  assert.equal(deathAngle(0.5, 1), deathAngle(0.9, 1), "once down it stays down");
  assert.ok(deathAngle(0.5, -1) < 0);
  assert.equal(deathAlpha(0.5), 1);
  assert.equal(deathAlpha(1), 0);
});

test("corpses: a kill leaves the animal where it stood, even after the sim moved it", () => {
  const state = createState(7);
  const animal = prey(state);
  const corpses = new Corpses();
  corpses.update(state, 0); // learns where everything stands
  const { x, y, id } = animal;
  animal.animalMode = "gone"; // the take spent the herd: sent home, hidden
  animal.x = animal.homeX + 3;
  animal.y = animal.homeY + 3;
  corpses.note([done(1, "hunt", id)]);
  assert.equal(corpses.list.length, 0, "stamped with the frame time on the next update");
  corpses.update(state, 5);
  assert.equal(corpses.list.length, 1);
  assert.equal(corpses.list[0]!.x, x);
  assert.equal(corpses.list[0]!.y, y);
  assert.equal(corpses.list[0]!.species, animal.species);
  assert.equal(corpses.list[0]!.start, 5);
  corpses.update(state, 5 + DEATH_S + 0.1);
  assert.equal(corpses.list.length, 0, "gone after it fades");
});

test("corpses: a miss, a fish and an unknown id show nothing", () => {
  const state = createState(7);
  const animal = prey(state);
  const corpses = new Corpses();
  corpses.update(state, 0);
  corpses.note([done(1, "hunt", animal.id), failed(1, "hunt", animal.id)]);
  corpses.note([done(1, "hunt", 999999)]);
  const fish = state.entities.find((e) => e.kind === "animal" && e.species && animalAct(e.species) !== "hunt");
  if (fish) corpses.note([done(1, "fish", fish.id)]);
  corpses.update(state, 1);
  assert.equal(corpses.list.length, 0);
});

test("corpses: dying animals join the frame's items in painter order, culled to the view", () => {
  const state = createState(7);
  const animal = prey(state);
  const v = view(state.world.width, state.world.height, { lift: 34 });
  const rows = state.world.tiles;
  const corpses = new Corpses();
  corpses.update(state, 0);
  corpses.note([done(1, "hunt", animal.id)]);
  const band = Math.floor(animal.x) + Math.floor(animal.y);
  const everywhere = { x: -1e6, y: -1e6, width: 2e6, height: 2e6 };
  const first = { band: band - 1, rect: { x: 0, y: 0, width: 1, height: 1 }, draw: () => undefined };
  const last = { band: band + 2, rect: { x: 0, y: 0, width: 1, height: 1 }, draw: () => undefined };
  const items = [first, last];
  corpses.addTo(items, state, ctx(), v, rows, 1, everywhere, 1);
  assert.deepEqual(items.map((i) => i.band), [band - 1, band, band + 2]);
  items[1]!.draw();
  const off = [first, last];
  corpses.addTo(off, state, ctx(), v, rows, 1.5, { x: -1e6, y: -1e6, width: 1, height: 1 }, 1);
  assert.equal(off.length, 2, "off screen: nothing added");
});
