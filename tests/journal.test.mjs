// The journal and character sheet as plain blocks.
import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const Journal = require("../engine/journal.js");
const Turn = require("../engine/turn.js");

const texts = list => list.flatMap(b => b.rows ? b.rows.flat() : b.items || [b.text]);

test("an empty journal shows the goal and a nudge", () => {
  const out = Journal.journal(Turn.fresh(7));
  assert.equal(out[0].text, "Goal");
  assert.equal(out.at(-1).cls, "qempty");
});

test("story memory and the ending appear", () => {
  const S = Turn.fresh(7);
  S.mem = { bible: "A sailor.", npcs: [{ name: "Ada", note: "lost" }], facts: ["a flare"], summary: "Rain." };
  S.g.over = true;
  const out = Journal.journal(S), all = texts(out);
  for (const t of ["A sailor.", "Ada: lost", "a flare", "Rain."]) assert.ok(all.includes(t), t);
  assert.ok(out.some(b => b.cls === "qfail"));
});

test("the sheet covers skills, clothing, condition and knowledge", () => {
  const S = Turn.fresh(7), pages = Journal.sheet(S), all = texts(pages.flatMap(x => x.blocks));
  assert.deepEqual(pages.map(x => x.title), ["About", "Abilities", "Condition", "Knows"]);
  for (const t of ["Skills", "Clothing", "Condition", "Knows"]) assert.ok(all.includes(t), t);
  assert.ok(all.every(t => typeof t === "string" && !t.includes("undefined")));
});
