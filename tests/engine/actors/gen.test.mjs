import { test } from "node:test";
import assert from "node:assert/strict";
import S from "../../../engine/index.js";
import Ch from "../../../engine/character/character.js";

const world = { rows: ["FFFFFFFF", "FFFFFFFF", "GGGGGGGG", "WWWWWWWW"], start: [1, 1], seed: 42 };
const rng = seed => S.seeded(seed);

test("gen: generated characters use the hero's budget, traits and backgrounds", () => {
  for (let seed = 1; seed <= 60; seed++) {
    const c = S.generateChar(rng(seed * 7919));
    assert.ok(c.name && Ch.BACKGROUNDS[c.bg], JSON.stringify(c));
    assert.ok(Ch.spent(c) <= Ch.POINTS, "inside the point budget: " + JSON.stringify(c));
    assert.deepEqual(Ch.clean(c), c, "already clean: stats, traits and age in range");
    const social = c.traits.filter(t => ["loyal", "fairMinded", "pragmatic", "stubborn", "proud", "wary"].includes(t));
    assert.ok(social.length <= 2, "at most two social traits");
  }
  assert.deepEqual(S.generateChar(rng(5)), S.generateChar(rng(5)), "same seed, same character");
});

test("gen: candidate pool derives from the world seed, picks are capped", () => {
  const a = S.candidatePool(42), b = S.candidatePool(42), c = S.candidatePool(43);
  assert.equal(a.length, S.POOL_SIZE);
  assert.deepEqual(a, b, "same seed, same pool on reload");
  assert.notDeepEqual(a.map(x => x.name), c.map(x => x.name), "another seed, another pool");
  assert.equal(new Set(a.map(x => x.name)).size, a.length, "names distinct");
  assert.equal(S.pickCandidates(a, [0, 2]).length, 2);
  assert.equal(S.pickCandidates(a, [0, 1, 2]), null, "pick at most two");
  assert.equal(S.pickCandidates(a, [9]), null);
  assert.equal(S.pickCandidates(a, [1, 1]).length, 1, "no picking the same person twice");
  const g = S.newGame(world, { name: "Hero" }, S.pickCandidates(a, [0, 1]));
  assert.equal(S.partySize(g), 3, "hero plus two picks is the cap");
  assert.ok(g.actors[1].rel && g.actors[2].rel, "picks start with a relation");
});

test("gen: arrival chances tie to kind, cap and storms", () => {
  const lone = S.newGame(world, { name: "Hero" });
  assert.equal(S.arrivalChance(lone, "wreck"), S.ARRIVALS.wreck.chance);
  const full = S.newGame(world, { name: "Hero" }, [{ name: "A" }, { name: "B" }]);
  assert.equal(S.arrivalChance(full, "wreck"), S.ARRIVALS.wreck.chance * 0.25, "rarer at the cap");
  lone.newcomer = { kind: "cave" };
  assert.equal(S.arrivalChance(lone, "cave"), 0, "nobody arrives while someone waits");
  const calm = S.newGame({ ...world, seed: 1 }, { name: "Hero" });
  if (!["storm", "thunder"].includes(S.weatherOf(calm)))
    assert.equal(S.arrivalChance(calm, "ashore"), 0, "castaways wash ashore after storms");
  assert.equal(S.arrivalChance(lone, "nonsense"), 0);
});

test("gen: a newcomer joins on a yes, waits on a no, then moves on", () => {
  const g = S.newGame(world, { name: "Hero", bg: "survivalist", will: 5, intuition: 5 });
  const n = S.rollArrival(g, "cave", () => 0, world); // roll 0 beats any chance; generation draws follow
  assert.ok(n && g.newcomer === n && n.char.name, "arrival waits in the state");
  assert.equal(S.rollArrival(g, "wreck", () => 0, world), null, "no second arrival while one waits");
  const refused = S.offerJoin(g, () => 0.999);
  assert.equal(refused.outcome, "refuse");
  assert.equal(S.partySize(g), 1, "a refusal does not join");
  assert.ok(g.newcomer, "they wait a while after refusing");
  g.time += 1; // a refused offer cannot be re-rolled in the same tick (#168)
  const joined = S.offerJoin(g, () => 0);
  assert.equal(joined.outcome, "accept");
  assert.equal(S.partySize(g), 2);
  assert.equal(g.newcomer, null);
  assert.equal(joined.actor.hunger, S.ARRIVALS.cave.hunger, "arrives with their own needs");
  assert.equal(joined.actor.inv.berries, 2, "and their own pack");
  assert.ok(joined.actor.rel.bond > 0, "and a relation toward the hero");

  const h = S.newGame(world, { name: "Hero" });
  S.rollArrival(h, "wreck", () => 0, world);
  h.time = h.newcomer.leavesAt;
  const notes = S.tick(h, "work", () => 0.99, world);
  assert.equal(h.newcomer, null, "ignored newcomers move on");
  assert.ok(notes.some(x => x.includes("moves on")), notes.join(" | "));
  const d = S.newGame(world, { name: "Hero" });
  S.rollArrival(d, "wreck", () => 0, world);
  assert.ok(S.dismissNewcomer(d) && d.newcomer === null, "the hero can turn them away");
});

test("gen: wary newcomers refuse more; a death frees a slot for a recruit", () => {
  const g = S.newGame(world, { name: "Hero", bg: "office" }, [{ name: "A" }, { name: "B" }]);
  g.actors[2].hp = 0; // a companion dies: the slot frees, the dead stay listed
  S.rollArrival(g, "cave", () => 0, world);
  g.newcomer.char = { ...g.newcomer.char, traits: ["loyal"] };
  g.newcomer.rel = S.startRel(g.newcomer.char, g.char);
  g.time += 1; // a refused offer cannot be re-rolled in the same tick (#168)
  const joined = S.offerJoin(g, () => 0);
  assert.equal(joined.outcome, "accept");
  assert.equal(g.actors.length, 4, "dead kept, recruit added");
  assert.equal(S.partySize(g), 3, "living party back at the cap");
  // The recruit survives a save/load round trip beside the dead companion.
  const back = S.cleanState(JSON.parse(JSON.stringify(g)), world);
  assert.equal(back.actors.length, 4);
  assert.equal(S.partySize(back), 3);
  assert.deepEqual(back.actors.map(a => a.char.name), g.actors.map(a => a.char.name));

  const wary = S.startRel({ bg: "castaway", traits: ["wary", "proud"] }, { bg: "office", traits: [] });
  const loyal = S.startRel({ bg: "castaway", traits: ["loyal"] }, { bg: "survivalist", traits: [] });
  assert.ok(wary.bond < loyal.bond - 15, "wary/proud starts far colder than loyal");
});

test("gen: old saves default relation, conduct, ration and newcomer", () => {
  const g = S.newGame(world, { name: "Hero" }, [{ name: "Mara", traits: ["loyal"] }]);
  const raw = JSON.parse(JSON.stringify(g));
  delete raw.conduct; delete raw.ration; delete raw.newcomer;
  for (const a of raw.actors) delete a.rel;
  const back = S.cleanState(raw, world);
  assert.equal(back.conduct.score, 50);
  assert.equal(back.ration, "equal");
  assert.equal(back.newcomer, null);
  assert.ok(back.actors[1].rel.bond > 45, "relation defaults from traits/background");
  // Junk is validated, not trusted.
  const junk = JSON.parse(JSON.stringify(g));
  junk.conduct = { score: 9999, masked: -5, exposures: "x" };
  junk.ration = "mine";
  junk.newcomer = { kind: "dragon", char: {}, x: 1, y: 1 };
  junk.actors[1].rel = { bond: 500, respect: "x", grievance: -3, together: -1 };
  const cleaned = S.cleanState(junk, world);
  assert.equal(cleaned.conduct.score, 100);
  assert.equal(cleaned.conduct.masked, 0);
  assert.equal(cleaned.ration, "equal");
  assert.equal(cleaned.newcomer, null);
  assert.equal(cleaned.actors[1].rel.bond, 100);
  assert.equal(cleaned.actors[1].rel.grievance, 0);
});
