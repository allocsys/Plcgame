// Alert icons v2 model: kind-group rail, worst first, cap +
// overflow, kin ask pill, all-quiet.
import assert from "node:assert/strict";
import { test } from "node:test";
import { alertRail, kinAsk, ALERT_RAIL_MAX } from
  "../../src/ui/colony-alerts-model.ts";
import type { ColonyAlert } from "../../src/ui/colony-tasks-model.ts";
import { startColony } from "../../src/sim/colony.ts";
import { allocateId, createState, makeActor } from "../../src/sim/state.ts";

let seq = 0;
const alert = (kind: string, severity: "warn" | "danger",
  extra: Partial<ColonyAlert> = {}): ColonyAlert => ({
  id: `${kind}-${seq++}`, kind, severity, who: "Mara", what: "job",
  missing: "thing", message: `${kind} message`, x: 1, y: 2,
  glyph: "!", ...extra,
});

test("rail groups by kind, worst severity first, counts kept", () => {
  const rail = alertRail([
    alert("needs", "warn"), alert("needs", "danger"),
    alert("cover", "warn"), alert("gate", "danger"),
    alert("belief", "warn"), alert("residue", "warn"),
    alert("danger", "danger"), alert("alarm", "danger"),
  ]);
  assert.deepEqual(rail.groups.map((g) => g.key),
    ["danger", "gate", "needs", "food", "uncanny"]);
  const needs = rail.groups.find((g) => g.key === "needs");
  assert.equal(needs?.severity, "danger"); // worst in group wins
  assert.equal(needs?.count, 2);
  assert.equal(rail.groups[0]?.count, 2); // danger + alarm merged
  assert.equal(rail.groups.find((g) => g.key === "uncanny")?.count, 2);
  assert.equal(rail.total, 8);
  assert.equal(rail.quiet, false);
});

test("rail caps at max groups, overflow carries the rest", () => {
  const kinds = ["danger", "gate", "cover", "fire", "needs",
    "no-bed", "noise", "belief"];
  const rail = alertRail(kinds.map((k) =>
    alert(k, k === "danger" ? "danger" : "warn")));
  assert.equal(rail.groups.length, ALERT_RAIL_MAX);
  assert.equal(rail.overflow.length, kinds.length - ALERT_RAIL_MAX);
  assert.equal(rail.overflowCount, kinds.length - ALERT_RAIL_MAX);
  assert.equal(rail.groups[0]?.key, "danger");
});

test("icons: food/fire/wood/bed/gate/noise named for the rail", () => {
  const rail = alertRail([
    alert("cover", "warn"), alert("fire", "warn", { what: "stoke" }),
    alert("low-stock", "warn",
      { missing: "5 wood", message: "wood is 3/8; chop to restock." }),
    alert("no-bed", "warn"), alert("gate", "warn"),
    alert("noise", "warn"),
  ]);
  const by = (key: string) => rail.groups.find((g) => g.key === key)
    ?? rail.overflow.find((g) => g.key === key);
  assert.equal(by("food")?.icon, "🍞");
  assert.equal(by("fire")?.label, "Stoke the fire");
  assert.equal(by("stock")?.icon, "🪵");
  assert.equal(by("stock")?.label, "Wood low");
  assert.equal(by("bed")?.icon, "🛏");
  assert.equal(by("gate")?.icon, "🚪");
  assert.equal(by("noise")?.icon, "🔊");
});

test("quiet rail and kin ask pill from daimon asking state", () => {
  assert.equal(alertRail([]).quiet, true);
  const state = createState(7);
  const hero = state.actors[0] as NonNullable<typeof state.actors[0]>;
  const mate = makeActor(allocateId(state), null, "companion",
    hero.x + 2, hero.y, 1.9, "Mara");
  state.actors.push(mate);
  startColony(state);
  assert.equal(kinAsk(state), null);
  state.daimon = { ...(state.daimon ?? {}),
    asking: { who: mate.id, until: state.step + 100 } } as typeof state.daimon;
  const kin = kinAsk(state);
  assert.equal(kin?.name, "Mara");
  assert.match(kin?.message ?? "", /Mara asks .* what is happening/);
  assert.equal(kin?.x, mate.x);
});
