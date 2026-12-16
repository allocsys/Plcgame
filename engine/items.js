// Every pack item is one entry here. Adding one needs no other code, except art in icons.js if `icon` is new.
// The order is the pack's order.
//  name, icon     what the pack shows
//  words          what a player may type for it ("gather 6 logs")
//  from           the action that gathers it (none = made some other way)
//  get            [menu label, hint] for gathering more
//  eat            { gain, order, cooksTo? } food: hunger restored, and which is eaten first (lowest). cooksTo = raw: spoils, can make you ill
//  ahead          the kind of place where it is gathered, for items the planner collects before setting out
//  risky          gathering it can hurt, so it is only gathered ahead by someone fit
//  ages           what happens in an abandoned camp: "keep", "decay" (slowly) or nothing (rots)
(function () {
  "use strict";
  const ITEMS = {
    wood: { name: "Wood", icon: "wood", words: ["wood", "firewood", "logs", "sticks"], from: "chop", get: ["Gather wood", "walks to the nearest forest"], ahead: "forest", ages: "decay" },
    berries: { name: "Berries", icon: "berries", words: ["berries"], from: "forage", get: ["Gather berries", "forage for food"], eat: { gain: 10, order: 2 } },
    fish: { name: "Fish", icon: "fish", words: ["fish"], from: "fish", get: ["Catch fish", "walks to the nearest water"], eat: { gain: 30, order: 3, cooksTo: "cooked" } },
    meat: { name: "Meat", icon: "meat", words: ["meat"], from: "hunt", get: ["Hunt for meat", "walks to the nearest forest or animal"], eat: { gain: 35, order: 4, cooksTo: "cooked" } },
    cooked: { name: "Cooked food", icon: "pot", words: [], eat: { gain: 40, order: 1 } },
    herbs: { name: "Herbs", icon: "herb", words: ["herbs", "herb"], from: "forage", get: ["Gather herbs", "forage, most herbs are in swamps"], ahead: "forage" },
    leaves: { name: "Leaves", icon: "leaf", words: ["leaves"], from: "forage", get: ["Gather leaves", "forage, most leaves are under trees"], ahead: "forage" },
    hides: { name: "Hides", icon: "hide", words: ["hides", "hide"], from: "hunt", get: ["Hunt for hides", "deer and boar give a hide"], ahead: "game", risky: true, ages: "keep" }
  };
  if (typeof module !== "undefined" && module.exports) module.exports = ITEMS;
  else globalThis.Items = ITEMS;
})();
