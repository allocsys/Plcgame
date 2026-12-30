// Overnight UI: dead direct remnants not built in colony,
// residue chips, escape/discovery panel-replace, kin answers in
// the alert detail, scroll-preserve live repaint.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { STEPS_PER_DAY } from "../../src/rules/time-scale.ts";
import { startColony } from "../../src/sim/colony.ts";
import { allocateId, createState, makeActor } from "../../src/sim/state.ts";
import type { ActorState } from "../../src/sim/state.ts";
import { step } from "../../src/sim/step.ts";
import { kinAsk } from "../../src/ui/colony-alerts-model.ts";
import { residueChip } from "../../src/ui/colony-host-model.ts";
import { personCards, personInspector } from "../../src/ui/colony-model.ts";

const read = (path: string): string =>
  readFileSync(new URL(`../../${path}`, import.meta.url), "utf8");

test("residue: chip, card and inspector pill from sim state", () => {
  const state = createState(7);
  const hero = state.actors[0] as ActorState;
  step(state, [{ kind: "recruit", actor: hero.id, candidate: 0 }]);
  const mate = state.actors[1] as ActorState;
  assert.equal(residueChip(mate, state.step), null);
  mate.hostResidue = {
    until: state.step + 3 * STEPS_PER_DAY, strength: 8, day: 1,
  };
  const chip = residueChip(mate, state.step);
  assert.equal(chip?.label, "◉ 8");
  assert.equal(chip?.daysLeft, 3);
  assert.match(chip?.pill ?? "", /residue 8 · fades ~3d/);
  const card = personCards(state).find((c) => c.id === mate.id);
  assert.equal(card?.residue, "◉ 8");
  const inspector = personInspector(state, mate.id);
  assert.ok(inspector?.pills.some((p) => /residue 8/.test(p)));
  mate.dead = true;
  assert.equal(residueChip(mate, state.step), null);
});

test("kin ask: carries hostId for answering from the detail", () => {
  const state = createState(7);
  const hero = state.actors[0] as ActorState;
  const mate = makeActor(allocateId(state), null, "companion",
    hero.x + 2, hero.y, 1.9, "Mara");
  state.actors.push(mate);
  startColony(state);
  state.daimon = { ...(state.daimon ?? {}),
    asking: { who: mate.id, until: state.step + 100 } } as typeof state.daimon;
  const kin = kinAsk(state);
  assert.equal(kin?.hostId, hero.id);
  assert.equal(kin?.commandsLive, true);
  assert.doesNotMatch(kin?.message ?? "", /open .* card/);
});

test("direct remnants: not built in colony, no CSS hides left", () => {
  const hud = read("src/ui/hud.ts");
  const css = read("src/app/colony.css");
  const main = read("src/app/main.ts");
  assert.match(hud, /const direct = colony \? null : createDirectHud/);
  assert.match(hud, /direct\?\.update\(state, timeScale\)/);
  assert.match(main, /colony: realGame/);
  for (const cls of ["hud-action", "hud-party", "hud-clock",
    "hud-vitals", "hud-needs", "hud-mind"]) {
    assert.doesNotMatch(css, new RegExp(`body\\.colony \\.${cls}`), cls);
  }
  // Scenario/adrift keep them: hud-direct builds all six pieces.
  const direct = read("src/ui/hud-direct.ts");
  for (const cls of ["hud-clock", "hud-needs", "hud-party",
    "hud-action"]) {
    assert.match(direct, new RegExp(cls), cls);
  }
  assert.match(direct, /createVitals/);
  assert.match(direct, /createMindGauge/);
});

test("escape/discovery: panel-replace, ambient yields, 55dvh slot", () => {
  const hud = read("src/ui/hud.ts");
  const css = read("src/app/colony.css");
  const corner = read("src/ui/hud-corner.css");
  assert.match(hud, /discovery\.update\(state, suppressed\)/);
  assert.match(hud, /escapePanel\.update\(state, suppressed \|\| disc\)/);
  assert.match(hud, /transient && !transientWas && suppressed/);
  assert.match(hud, /cb\.onTransientOpen\?\.\(\)/);
  assert.match(read("src/app/main.ts"),
    /onTransientOpen: \(\) => colonyRef\.ui\?\.closePanels\(\)/);
  assert.match(read("src/app/main.ts"),
    /otherPanelOpen: \(\) => colonyRef\.ui\?\.panelOpen/);
  assert.match(css,
    /:has\(\.hud-escape-panel:not\(\[hidden\]\)\) \.colony-alerts/);
  assert.match(css,
    /:has\(\.hud-escape-panel:not\(\[hidden\]\)\) \.hud-corner/);
  assert.match(corner, /\.hud-escape-panel \{[^}]*max-height: 55dvh/);
  assert.match(corner, /\.hud-escape-panel \{[^}]*bottom: calc\(env\(safe-area-inset-bottom\) \+ 132px\)/);
});

test("kin answer + scroll preserve on touched panels", () => {
  const alerts = read("src/app/colony-alerts.ts");
  const host = read("src/app/colony-host.ts");
  assert.match(alerts, /answerRow\(kin\.hostId, kin\.host, send, notice\)/);
  assert.match(host, /kind: "answerDaimon", actor: hostId, answer/);
  // Detail, inspector, sheet, escape, discovery: capture + restore.
  assert.match(alerts, /detailScroll/);
  assert.match(read("src/app/colony.ts"), /sheetBody\.scrollTop = Math\.min\(scrollTop/);
  assert.match(read("src/ui/hud.ts"), /sheetBody\.scrollTop = Math\.min\(scrollTop/);
  for (const f of ["src/ui/hud-escape.ts", "src/ui/hud-discovery.ts",
    "src/ui/hud-adrift.ts"]) {
    const src = read(f);
    assert.match(src, /const scrollTop = panel\.scrollTop/, f);
    assert.match(src, /panel\.scrollTop = scrollTop/, f);
    assert.doesNotMatch(src, /scroll.*pause|pause.*scroll/i, f);
  }
});
