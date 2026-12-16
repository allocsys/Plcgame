// Every pack item is one entry here. Adding one needs no other code, except art in icons.js if `icon` is new.
// The order is the pack's order.
//  name, icon     what the pack shows
//  words          what a player may type for it ("gather 6 logs")
//  from           the action that gathers it (none = made some other way)
//  get            [menu label, hint] for gathering more
//  eat            { gain, order, cooksTo? } food: hunger restored, and which is eaten first (lowest). cooksTo = raw: spoils, can make you ill
//  life           { risky?, gone } ticks a portion keeps: past risky it can make you ill, past gone it rots away (batches in survival.js)
//  ahead          the kind of place where it is gathered, for items the planner collects before setting out
//  risky          gathering it can hurt, so it is only gathered ahead by someone fit
//  ages           what happens in an abandoned camp: "keep", "decay" (slowly) or nothing (rots)
//  holds, boils   a water container: drinks it carries, and whether carried water can be boiled in it
//  make           materials the `make` action builds it from (containers; garments and tools live in survival.js)
(function () {
  "use strict";
  const ITEMS = {
    wood: { name: "Wood", icon: "wood", words: ["wood", "firewood", "logs", "sticks"], from: "chop", get: ["Gather wood", "walks to the nearest forest"], ahead: "forest", ages: "decay" },
    stones: { name: "Stones", icon: "stones", words: ["stones", "stone"], from: "gather", get: ["Gather stones", "walks to the nearest rocks or hills"], ahead: "stones", ages: "keep" },
    berries: { name: "Berries", icon: "berries", words: ["berries"], from: "forage", get: ["Gather berries", "forage for food"], eat: { gain: 10, order: 2 }, life: { gone: 72 } },
    fish: { name: "Fish", icon: "fish", words: ["fish"], from: "fish", get: ["Catch fish", "walks to the nearest water"], eat: { gain: 30, order: 5, cooksTo: "cooked" }, life: { risky: 24, gone: 72 } },
    meat: { name: "Meat", icon: "meat", words: ["meat"], from: "hunt", get: ["Hunt for meat", "walks to the nearest forest or animal"], eat: { gain: 35, order: 6, cooksTo: "cooked" }, life: { risky: 24, gone: 72 } },
    crab: { name: "Crab", icon: "crab", words: ["crabs", "crab"], from: "forage", get: ["Gather crabs", "forage the shore where crabs scuttle"], eat: { gain: 18, order: 4, cooksTo: "cooked", risk: 0.45 }, life: { risky: 18, gone: 48 } },
    eggs: { name: "Eggs", icon: "egg", words: ["eggs", "egg"], from: "forage", get: ["Gather eggs", "forage where birds nest"], eat: { gain: 14, order: 4, cooksTo: "cooked", risk: 0.2 }, life: { risky: 48, gone: 96 } },
    cooked: { name: "Cooked food", icon: "pot", words: [], eat: { gain: 40, order: 1 }, life: { risky: 48, gone: 96 } },
    dried: { name: "Dried food", icon: "dried", words: ["dried food", "dried"], eat: { gain: 30, order: 3 }, life: { gone: 240 } },
    herbs: { name: "Herbs", icon: "herb", words: ["herbs", "herb"], from: "forage", get: ["Gather herbs", "forage, most herbs are in swamps"], ahead: "forage" },
    leaves: { name: "Leaves", icon: "leaf", words: ["leaves"], from: "forage", get: ["Gather leaves", "forage, most leaves are under trees"], ahead: "forage" },
    hides: { name: "Hides", icon: "hide", words: ["hides", "hide"], from: "hunt", get: ["Hunt for hides", "deer, boar and goats give a hide"], ahead: "game", risky: true, ages: "keep" },
    feathers: { name: "Feathers", icon: "feather", words: ["feathers", "feather"], from: "forage", get: ["Gather feathers", "forage where birds nest, or hunt a bird"], ahead: "forage", ages: "keep" },
    shell: { name: "Turtle shell", icon: "shell", words: ["shells", "shell", "turtle shell"], from: "hunt", get: ["Hunt for a shell", "turtles on the shore leave a shell"], holds: 1, ages: "keep" },
    bamboo: { name: "Bamboo", icon: "bamboo", words: ["bamboo"], from: "forage", get: ["Look for bamboo", "forage in the forest"], ahead: "forest", ages: "keep" },
    flask: { name: "Bamboo flask", icon: "flask", words: ["flask", "flasks", "bamboo flask"], from: "make", get: ["Make a flask", "1 bamboo and 1 leaves; holds 2 drinks"], holds: 2, boils: true, make: { bamboo: 1, leaves: 1 }, ages: "keep" },
    pot: { name: "Clay pot", icon: "claypot", words: ["pot", "pots", "clay pot"], from: "make", get: ["Make a clay pot", "3 stones; holds 4 drinks"], holds: 4, boils: true, make: { stones: 3 }, ages: "keep" }
  };
  if (typeof module !== "undefined" && module.exports) module.exports = ITEMS;
  else globalThis.Items = ITEMS;
})();
