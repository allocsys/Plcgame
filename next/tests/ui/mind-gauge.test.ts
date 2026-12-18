import assert from "node:assert/strict";
import { test } from "node:test";
import { STAGE_AT, STRAIN_HEADACHE, STRAIN_POUNDING, STRAIN_REFUSE } from "../../src/rules/mind.ts";
import { gaugeModel } from "../../src/ui/hud-mind.ts";

test("mind gauge: quiet and hidden with no strain and no suspicion", () => {
  const model = gaugeModel(0, 0);
  assert.equal(model.quiet, true);
  assert.equal(model.band, "clear");
  assert.equal(model.stage, 1);
});

test("mind gauge: strain bands follow the thresholds", () => {
  assert.equal(gaugeModel(STRAIN_HEADACHE, 0).band, "headache");
  assert.equal(gaugeModel(STRAIN_POUNDING, 0).band, "pounding");
  assert.equal(gaugeModel(STRAIN_REFUSE, 0).band, "refusing");
  assert.equal(gaugeModel(STRAIN_HEADACHE, 0).quiet, false);
});

test("mind gauge: the eye opens as suspicion rises", () => {
  const stages = [0, STAGE_AT[0], STAGE_AT[1], STAGE_AT[2]].map((s) => gaugeModel(0, s).stage);
  assert.deepEqual(stages, [1, 2, 3, 4]);
  assert.equal(gaugeModel(0, STAGE_AT[0]).quiet, false);
});

test("mind gauge: the label shows no numbers", () => {
  assert.ok(!/\d/.test(gaugeModel(70, 60).title));
});
