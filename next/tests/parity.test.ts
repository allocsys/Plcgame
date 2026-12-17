// Parity checklist test (S6-T2, plan.md Slice 6): every item on
// the parity checklist maps to named tests in real test files,
// facet by facet, so renaming or deleting the covering test
// fails here instead of silently dropping parity coverage.
// A facet must name a test that actually exercises that facet;
// loose "some test in a related file" mappings do not count.
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { test } from "node:test";

// [checklist item, [[facet, test file (relative to tests/), exact test name], ...]]
const CHECKLIST: [string, [string, string, string][]][] = [
  ["needs/deprivation", [
    ["need drain", "sim/needs.test.ts",
      "needs drain exactly the RATE per-tick rates over one old tick of steps"],
    ["starvation", "sim/needs.test.ts",
      "starvation damages hp at the old rate and kills with a cause"],
    ["dehydration", "sim/needs.test.ts",
      "thirst damages twice as fast as hunger (old DMG)"],
    ["stacked deprivation damage", "rules/needs.test.ts",
      "damage per tick stacks empty needs, bleeding and sickness (old DMG)"],
    ["exhaustion collapse", "sim/needs.test.ts",
      "exhaustion collapses the actor into sleep, then they wake rested"],
  ]],
  ["weather/seasons", [
    ["seasons table", "rules/weather.test.ts",
      "S3-T1 equality: seasons table and season-of-day match the old engine"],
    ["daily weather", "rules/weather.test.ts",
      "S3-T1 equality: weatherOfDay matches old for same seed+day (15 seeds x 200 days)"],
    ["daylight by season", "rules/weather.test.ts",
      "S3-T1 equality: daylight and night match old daylight()/isNight() at whole ticks, all seasons"],
    ["weather in sim", "rules/weather.test.ts",
      "sim: rain soaks the hero, drains a fire faster, and chill bends warmth"],
  ]],
  ["animals/depletion", [
    ["species and spawns", "sim/animals.test.ts",
      "S3-T2 equality: species table and spawn spots match the old engine"],
    ["hunting yields", "sim/animals.test.ts",
      "hunt yields are per species: deer meat+hide, turtle meat+shell, bird meat+feathers"],
    ["prey depletion and regrowth", "sim/animals.test.ts",
      "depletion: spent prey is gone until regrowth brings a whole unit back"],
    ["resource depletion and regrowth", "sim/items.test.ts",
      "chop yields wood and depletes the tree; regrowth refills it"],
  ]],
  ["items/recipes/tools/wear", [
    ["crafting costs", "sim/items.test.ts",
      "craft deducts costs, yields worked goods, and rejects what cannot be paid"],
    ["recipes", "sim/items.test.ts",
      "cook turns raw food cooked at a fire; a stew recipe combines ingredients"],
    ["recipe table", "rules/items.test.ts",
      "recipes port the old combined meals and their checks"],
    ["tool wear and breaking", "rules/tools-buildings.test.ts",
      "tool wear: useTool counts down, breaks at zero, nearly warns"],
    ["workbench gating and mend", "sim/buildings-sites.test.ts",
      "bench gating: bow needs the bench, spear does not; mend before break"],
    ["tool wear in use", "sim/buildings-sites.test.ts",
      "tool wear in use: axe and saw wear chopping, hammer wears building"],
  ]],
  ["buildings", [
    ["shelter, expansion, insulation", "sim/buildings-sites.test.ts",
      "shelter builds for 4 wood, covers the sleeper, expands and insulates"],
    ["shelter capacity", "sim/buildings-sites.test.ts",
      "capacity enforced: a second sleeper under a cap-1 tent sleeps rough, named"],
    ["firepit to fireplace", "sim/buildings-sites.test.ts",
      "firepit then hearth then fireplace: costs, burn and stoke grow"],
    ["storage pit", "sim/buildings-sites.test.ts",
      "storage pit: stash caps at 12, retrieve returns it, food ages half rate"],
    ["garden, rack, bench", "sim/buildings-sites.test.ts",
      "garden: plant 2, ripen, harvest more; rack and bench stand"],
  ]],
  ["clothing/wetness", [
    ["garment warmth/rain/wear", "sim/predators.test.ts",
      "clothing: worn warmth/rain shares, wear halves, overheating activates"],
    ["coat in sim", "sim/predators.test.ts",
      "sim: wearing a hide coat keeps warmth on a cold night"],
    ["wetness numbers", "rules/weather.test.ts",
      "wetness, wet chill and overheating port the old numbers"],
    ["drying off in sim", "rules/weather.test.ts",
      "sim: shelter keeps rain off and a lit fire dries a soaked hero fastest"],
  ]],
  ["spoilage/drying", [
    ["spoilage in sim", "sim/items.test.ts",
      "spoilage: berries rot after three days with an event; fresh stock stays"],
    ["spoilage boundaries", "rules/items.test.ts",
      "spoilage ages rescale from old ticks: risky and gone boundaries"],
    ["drying rack", "sim/stores-mood.test.ts",
      "drying: hang, dry over time, collect; rain pauses, smoke hurries"],
    ["salt curing", "sim/stores-mood.test.ts",
      "salt: boil seawater at the shore, cure raw food"],
  ]],
  ["traps", [
    ["trap outcome", "sim/predators.test.ts",
      "trap outcome is deterministic and catches over a day left set"],
    ["trap in sim", "sim/predators.test.ts",
      "sim: set a snare, check it later, take the catch; trap wears out"],
  ]],
  ["sites", [
    ["site discovery and loot", "sim/buildings-sites.test.ts",
      "sites: discovery by proximity, wreck loot once, spring and cave work"],
    ["lookout", "sim/buildings-sites.test.ts",
      "lookout climb spots sites and reads sign and forecast"],
    ["site placement", "rules/tools-buildings.test.ts",
      "site spawns are deterministic and placed on land away from spawn"],
  ]],
  ["dog", [
    ["dog taming and orders", "sim/predators.test.ts",
      "dog: arrives day 3, feeding tames, follows, stays on order"],
  ]],
  ["predators", [
    ["first-night warning", "sim/predators.test.ts",
      "predators: first at-risk night is tracks and a howl only"],
    ["fire keeps predators off", "sim/predators.test.ts",
      "predators: a lit fire keeps the hunter 3 tiles away, no mauling"],
    ["notice wakes sleepers", "sim/predators.test.ts",
      "predators: notice radius wakes a sleeper and interrupts work"],
    ["one-night guarantee", "sim/predators.test.ts",
      "one-night guarantee: a healthy actor cannot be killed by predators in one night"],
  ]],
  ["mood/dreams/omens/milestones", [
    ["mood, milestones, dream in sim", "sim/stores-mood.test.ts",
      "mood: meals, drift, milestones and a dream on waking"],
    ["milestones award once", "rules/mood-escape.test.ts",
      "milestones award once and clean"],
    ["dream/omen picks", "rules/mood-escape.test.ts",
      "dreams and omens are seeded and state-bent"],
    ["awake omen in sim", "sim/stores-mood.test.ts",
      "omen: a rare awake omen lands once, then the three-day gap holds"],
    ["mood bends pace", "sim/relations.test.ts",
      "mood bends work pace: low spirits chop slower than elated"],
  ]],
  ["party/bonds/conduct/stances/queues/delegation", [
    ["bonds", "rules/bonds.test.ts",
      "rel events: deltas, grievance raise/amend, meals counted"],
    ["bond warming", "sim/relations.test.ts",
      "time together warms bond daily; grievance cools per tick"],
    ["conduct", "sim/relations.test.ts",
      "conduct: selfish acts raise grievance, charisma masks, exposure ends it"],
    ["follow stance", "sim/party.test.ts",
      "follow stance follows and lends a hand with the hero's work"],
    ["guard stance", "sim/party.test.ts",
      "guard stance keeps camp and tends the fire"],
    ["work queue", "sim/party.test.ts",
      "queue: urgent needs go first between jobs, the queue waits"],
    ["delegation", "sim/party.test.ts",
      "delegation orders one companion; group delegation shares the spot"],
    ["recruiting", "sim/companions.test.ts",
      "candidate pool is seed-stable, distinct, and recruit picks join beside the hero"],
  ]],
  ["story memory/journal", [
    ["memory caps and condensing", "director/providers.test.ts",
      "prompt and memory caps hold however big the inputs"],
    ["memory keeps decisions verbatim", "director/providers.test.ts",
      "story memory keeps recent beats and say-lines, condenses older days"],
    ["journal model", "director/beats.test.ts",
      "narration feed and journal model surface beat lines"],
    ["journal from fallback", "director/controller.test.ts",
      "no director: fallback dawn batch lands in journal and state"],
  ]],
  ["rescue/raft endings", [
    ["signal rescue", "sim/endings.test.ts",
      "signal: unseen without a ship, seen on a ship day, lone rescue ends"],
    ["mirror flash", "sim/endings.test.ts",
      "mirror: flash counts on a ship day in clear daylight"],
    ["rescue boat boarding", "sim/endings.test.ts",
      "rescue boat: party window, hero boards and leaves one behind"],
    ["raft building", "sim/endings.test.ts",
      "raft: assemble, enlarge, mend"],
    ["raft launch success", "sim/endings.test.ts",
      "raft launch: success ends rescued, supplies spent"],
    ["raft launch failure", "sim/endings.test.ts",
      "raft launch: failure washes back hurt or loses at sea"],
    ["death ending", "sim/endings.test.ts",
      "death ending when nobody is left; promotion when a companion remains"],
  ]],
  ["character creation", [
    ["sheet applies once", "sim/endings.test.ts",
      "character creation applies at new game and refuses late/overspent"],
  ]],
  ["mutiny", [
    ["warning and let-go", "sim/endings.test.ts",
      "mutiny: threshold, let-go with supporters, takeover"],
    ["takeover", "sim/endings.test.ts",
      "mutiny: an ignored warning with supporters hands the party to the mutineer"],
  ]],
  ["water purification", [
    ["boiling dirty water", "sim/items.test.ts",
      "water: drink from the lake, fill dirty, boil carried water safe"],
  ]],
  ["rationing", [
    ["policy judged at meals", "sim/relations.test.ts",
      "rationing judged once at a shared meal; toggling cannot farm it"],
    ["shared pool", "sim/relations.test.ts",
      "hero eating beside the party shares the pool under the policy"],
  ]],
  ["persuasion", [
    ["refusal", "sim/relations.test.ts",
      "persuasion: contested dangerous order refuses with reasons, then waits"],
    ["counter-offer", "sim/relations.test.ts",
      "persuasion: counter-offer is stored and acceptable without a re-roll"],
    ["dialogue proposals", "sim/relations.test.ts",
      "dialogue proposals: share food, ask to share, ask to rest"],
  ]],
];

const testsDir = new URL("./", import.meta.url);

function declaredTests(file: string): string[] {
  const path = new URL(file, testsDir);
  assert.ok(existsSync(path), `parity: mapped test file ${file} is missing`);
  const source = readFileSync(path, "utf8");
  return [...source.matchAll(/^\s*test\("((?:[^"\\]|\\.)*)"/gm)]
    .map((match) => (match[1] as string).replace(/\\"/g, '"'));
}

test("parity checklist: every item maps to real named tests", () => {
  assert.equal(CHECKLIST.length, 20, "checklist item count (plan.md Slice 6)");
  const seenItems = new Set<string>();
  const cache = new Map<string, string[]>();
  for (const [item, facets] of CHECKLIST) {
    assert.ok(!seenItems.has(item), `duplicate checklist item ${item}`);
    seenItems.add(item);
    assert.ok(facets.length > 0, `${item}: no facet mapped`);
    const seenFacets = new Set<string>();
    for (const [facet, file, name] of facets) {
      assert.ok(!seenFacets.has(facet), `${item}: duplicate facet ${facet}`);
      seenFacets.add(facet);
      if (!cache.has(file)) cache.set(file, declaredTests(file));
      assert.ok(
        (cache.get(file) as string[]).includes(name),
        `${item} / ${facet}: no test named "${name}" in tests/${file} ` +
          "(renamed or deleted? update the mapping only if parity still holds)",
      );
    }
  }
});
