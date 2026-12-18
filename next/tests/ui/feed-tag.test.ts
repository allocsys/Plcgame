// Feed lines say who they are about (toasts): a companion's line has
// their name and party colour and reads in the third person.
import assert from "node:assert/strict";
import { test } from "node:test";
import { parseFeedTag, stripFeedTag, tagFeed, thirdPerson } from "../../src/ui/feed-tag.ts";
import { actorColour } from "../../src/ui/party-model.ts";
import { createState } from "../../src/sim/state.ts";
import { step } from "../../src/sim/step.ts";

test("thirdPerson: present verbs take an s, past and modal verbs stay", () => {
  assert.equal(thirdPerson("You find nothing."), "finds nothing.");
  assert.equal(thirdPerson("You catch a fish."), "catches a fish.");
  assert.equal(thirdPerson("You try again."), "tries again.");
  assert.equal(thirdPerson("You are tired."), "is tired.");
  assert.equal(thirdPerson("You found nothing."), "found nothing.");
  assert.equal(thirdPerson("You can't carry more."), "can't carry more.");
  assert.equal(thirdPerson("Hungry — find food"), "Hungry — find food");
});

test("a companion's line carries their name and party colour", () => {
  const state = createState(7);
  step(state, [{ kind: "recruit", actor: state.actors[0]?.id as number, candidate: 0 }]);
  const mate = state.actors[1];
  assert.ok(mate, "a companion joined");
  const tagged = tagFeed({ type: "note", actor: mate.id, text: "x" }, "You find nothing.", state);
  assert.ok(tagged);
  const tag = parseFeedTag(tagged);
  assert.deepEqual(tag, { colour: actorColour(mate), name: mate.name, text: "finds nothing." });
  assert.equal(stripFeedTag(tagged), "finds nothing.");
});

test("the hero's line keeps You and gets no name; untagged lines pass through", () => {
  const state = createState(7);
  const hero = state.actors[0];
  assert.ok(hero);
  const tagged = tagFeed({ type: "note", actor: hero.id, text: "x" }, "You find nothing.", state);
  assert.ok(tagged);
  const tag = parseFeedTag(tagged);
  assert.equal(tag?.name, "");
  assert.equal(tag?.text, "You find nothing.");
  assert.equal(tagFeed({ type: "narration", text: "hi", source: "x" }, "hi", state), "hi");
  assert.equal(tagFeed({ type: "note", actor: hero.id, text: "x" }, null, state), null);
  assert.equal(stripFeedTag("plain"), "plain");
});
