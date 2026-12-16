// Every pack item is one entry here. Adding one needs no other code, except art in icons.js if `icon` is new.
// The order is the pack's order.
//  name, icon     what the pack shows
//  words          what a player may type for it ("gather 6 logs")
//  from           the action that gathers it (none = made some other way)
//  get            [menu label, hint] for gathering more
//  eat            { gain, order, cooksTo?, thirst?, warmth?, care?, wellFed? } food: hunger restored, and which is eaten first (lowest).
//                 cooksTo = raw: spoils, can make you ill. thirst/warmth ride along; care is ticks of remedy
//                 care an ill castaway gets from eating it; wellFed is how long a proper meal well-feds him (mood.js)
//  life           { risky?, gone } ticks a portion keeps: past risky it can make you ill, past gone it rots away (batches in survival.js)
//  ahead          the kind of place where it is gathered, for items the planner collects before setting out
//  risky          gathering it can hurt, so it is only gathered ahead by someone fit
//  ages           what happens in an abandoned camp: "keep", "decay" (slowly) or nothing (rots)
//  holds, boils   a water container: drinks it carries, and whether carried water can be boiled in it
//  make           materials the `make` action builds it from (containers and worked goods; garments and tools live in survival.js)
//  yields         how many one `make` gives (default 1)   bench  making it needs a workbench   mortar  making it needs a mortar tool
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
    stew: { name: "Stew", icon: "stew", words: ["stew"], from: "cook", get: ["Cook a stew", "1 meat and 1 berries at a fire; a proper meal"], eat: { gain: 62, order: 0, warmth: 5, wellFed: 48 }, life: { risky: 48, gone: 96 } },
    soup: { name: "Soup", icon: "soup", words: ["soup", "broth"], from: "cook", get: ["Cook soup", "1 fish or crab, 1 herbs and water, in a pot or flask at a fire; kind to the ill"], eat: { gain: 52, order: 0, thirst: 20, warmth: 8, care: 24, wellFed: 36 }, life: { risky: 24, gone: 72 } },
    dried: { name: "Dried food", icon: "dried", words: ["dried food", "dried"], eat: { gain: 30, order: 3 }, life: { gone: 240 } },
    herbs: { name: "Herbs", icon: "herb", words: ["herbs", "herb"], from: "forage", get: ["Gather herbs", "forage, most herbs are in swamps"], ahead: "forage" },
    leaves: { name: "Leaves", icon: "leaf", words: ["leaves"], from: "forage", get: ["Gather leaves", "forage, most leaves are under trees"], ahead: "forage" },
    hides: { name: "Hides", icon: "hide", words: ["hides", "hide"], from: "hunt", get: ["Hunt for hides", "deer, boar and goats give a hide"], ahead: "game", risky: true, ages: "keep" },
    feathers: { name: "Feathers", icon: "feather", words: ["feathers", "feather"], from: "forage", get: ["Gather feathers", "forage where birds nest, or hunt a bird"], ahead: "forage", ages: "keep" },
    shell: { name: "Turtle shell", icon: "shell", words: ["shells", "shell", "turtle shell"], from: "hunt", get: ["Hunt for a shell", "turtles on the shore leave a shell"], holds: 1, ages: "keep" },
    bamboo: { name: "Bamboo", icon: "bamboo", words: ["bamboo"], from: "forage", get: ["Look for bamboo", "forage in the forest"], ahead: "forest", ages: "keep" },
    flask: { name: "Bamboo flask", icon: "flask", words: ["flask", "flasks", "bamboo flask"], from: "make", get: ["Make a flask", "1 bamboo and 1 leaves; holds 2 drinks"], holds: 2, boils: true, make: { bamboo: 1, leaves: 1 }, ages: "keep" },
    pot: { name: "Clay pot", icon: "claypot", words: ["pot", "pots", "clay pot"], from: "make", get: ["Make a clay pot", "3 stones; holds 4 drinks"], holds: 4, boils: true, make: { stones: 3 }, ages: "keep" },
    planks: { name: "Planks", icon: "planks", words: ["planks", "plank"], from: "chop", get: ["Saw planks", "chop in the forest with a saw; planks pay the wood share of a building"], ahead: "forest", ages: "decay" },
    clay: { name: "Clay", icon: "clay", words: ["clay"], from: "dig", get: ["Dig clay", "dig in a swamp or on the shore; a shovel digs faster and deeper"], ahead: "swamp", ages: "keep" },
    bricks: { name: "Clay bricks", icon: "bricks", words: ["bricks", "brick", "clay bricks"], from: "make", get: ["Make clay bricks", "2 clay makes 2 bricks; bricks pay the stone share of a building"], ahead: "swamp", make: { clay: 2 }, yields: 2, ages: "keep" },
    arrows: { name: "Arrows", icon: "arrows", words: ["arrows", "arrow"], from: "make", get: ["Make arrows", "1 wood and 1 feather make 3 arrows at a workbench"], ahead: "bench", make: { wood: 1, feathers: 1 }, yields: 3, bench: true, ages: "keep" },
    medicine: { name: "Medicine", icon: "medicine", words: ["medicine"], from: "make", get: ["Make medicine", "grind 2 herbs in a mortar; treats injury and illness together"], ahead: "forage", make: { herbs: 2 }, mortar: true, ages: "keep" },
    rope: { name: "Rope", icon: "rope", words: ["rope", "ropes"], from: "make", get: ["Make rope", "twist 4 leaves into rope; lashes buildings and a raft together"], ahead: "forage", make: { leaves: 4 }, ages: "keep" },
    salt: { name: "Salt", icon: "salt", words: ["salt"], from: "salt", get: ["Make salt", "boil seawater in a pot over a fire at the shore"], ahead: "water", ages: "keep" },
    salted: { name: "Salted food", icon: "salted", words: ["salted food", "salted"], eat: { gain: 32, order: 3 }, life: { gone: 480 } },
    jam: { name: "Berry jam", icon: "jam", words: ["berry jam", "jam"], from: "cook", get: ["Make berry jam", "2 berries and 1 salt at a fire; keeps about fifteen days"], eat: { gain: 26, order: 3, wellFed: 12 }, life: { gone: 360 } },
    trailmix: { name: "Trail mix", icon: "trailmix", words: ["trail mix"], from: "cook", get: ["Mix trail mix", "1 dried food and 1 berries, no fire needed; keeps about ten days"], eat: { gain: 46, order: 1, wellFed: 24 }, life: { gone: 240 } },
    tea: { name: "Herb tea", icon: "tea", words: ["herb tea", "tea"], from: "cook", get: ["Brew herb tea", "1 herbs and water, in a pot or flask at a fire; a remedy for illness"], eat: { gain: 4, order: 8, thirst: 30, warmth: 10, care: 24 }, life: { risky: 12, gone: 36 } },
    torch: { name: "Torch", icon: "torch", words: ["torch", "torches"], from: "make", get: ["Make a torch", "1 wood and 2 leaves; light it to carry fire through the dark"], ahead: "forest", make: { wood: 1, leaves: 2 }, ages: "decay" },
    mirror: { name: "Signal mirror", icon: "mirror", words: ["signal mirror", "mirror"], from: "make", get: ["Make a signal mirror", "1 shell polished with 2 stones at a workbench; flash it at a passing ship on a clear day"], ahead: "bench", make: { shell: 1, stones: 2 }, bench: true, ages: "keep" },
    raftpart: { name: "Raft parts", icon: "raftpart", words: ["raft parts", "raft part"], from: "make", get: ["Make raft parts", "2 planks, 1 rope and 2 wood at a workbench; three parts assemble a raft"], ahead: "bench", make: { planks: 2, rope: 1, wood: 2 }, bench: true, ages: "decay" }
  };
  if (typeof module !== "undefined" && module.exports) module.exports = ITEMS;
  else globalThis.Items = ITEMS;
})();
