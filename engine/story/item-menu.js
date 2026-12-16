// Item menu (plan.md R4.2): what tapping a pack item offers right now, and why not when it cannot.
import Sv from "../index.js";

// ---- Item menu ----
// Tapping a pack item opens a small menu instead of acting at once: what you can do with it right now (and why not, when you cannot) and a
// "Check" text about it. Each action's cmd goes straight to localPlan, so the menu can never offer something the engine would refuse to parse.
export const ITEM_NAMES = Object.fromEntries(Object.entries(Sv.ITEMS).map(([k, it]) => [k, it.name]));
// How to get more of an item: [label, act, hint]. Always offered; the engine walks to the right place. Cooked food comes from cooking.
const GATHER = Object.fromEntries(Object.entries(Sv.ITEMS).filter(([, it]) => it.from).map(([k, it]) => [k, [it.get[0], it.from === "make" || Sv.RECIPES[k] ? { act: it.from, item: k } : it.from, it.get[1]]]));
const burning = g => (g.fires || []).some(f => f.until > g.time);
export function itemMenu(item, g, world) {
  if (!Object.hasOwn(ITEM_NAMES, item) || !g || !world) return null;
  const n = g.inv[item] || 0, W = Sv.WOOD, E = Sv.EAT, code = Sv.tile(world, g.x, g.y), acts = [], hungry = Sv.MAX_NEED - 5;
  const add = (label, cmd, hint, why, log) => acts.push({ label, cmd, hint, why: why || "", log: log || label.toLowerCase() });
  const lack = need => g.inv.wood < need ? "Needs " + need + " wood (you have " + g.inv.wood + ")" : "";
  const notHungry = g.hunger >= hungry ? "You are not hungry" : "";
  const hungerNow = " Right now your hunger is " + Sv.needLabel(Math.round(g.hunger)) + ".";
  const odds = r => Math.round(r * 10) + " in 10";
  const none = n < 1 ? "You have none" : "";
  const lack0 = need => n < need ? "Needs " + need + " (you have " + n + ")" : "";
  const buildWhy = (kind, hereBad) => { const d = Sv.BUILDINGS[kind], lacking = Object.entries(d.make).find(([m, c]) => Sv.buildHave(g.inv, m) < c);
    return lacking ? "Needs " + lacking[1] + " " + lacking[0] + " (you have " + Sv.buildHave(g.inv, lacking[0]) + (lacking[0] === "wood" ? ", planks count" : lacking[0] === "stones" ? ", bricks count" : "") + ")" : hereBad || ""; };
  // A tool's menu entry: make it, remake it, or mend it, with the bench lock named when it applies.
  const toolAdd = k => { const t = Sv.TOOLS[k], left = Sv.toolUses(g, k), mend = Sv.repairCost(g, k), benchWhy = t.bench && !Sv.benchHere(g) ? "Needs a workbench: stand at one" : "";
    if (mend) add("Mend your " + t.name, { act: "repair", item: k }, Object.entries(mend).map(([m, c]) => c + " " + m).join(", ") + "; " + left + " of " + t.uses + " uses left",
      Object.entries(mend).some(([m, c]) => g.inv[m] < c) ? "Needs " + Object.entries(mend).map(([m, c]) => c + " " + m).join(" and ") : benchWhy, "mend my " + t.name);
    else add((left === 0 ? "Remake a " : "Make a ") + t.name, { act: "make", item: k }, Object.entries(t.make).map(([m, c]) => c + " " + m).join(", ") + "; " + t.info + " (" + t.uses + " uses)",
      left > 0 ? "You already have one (" + left + " uses left)" : Object.entries(t.make).some(([m, c]) => g.inv[m] < c) ? "Needs " + Object.entries(t.make).map(([m, c]) => c + " " + m).join(" and ") : benchWhy, "make a " + t.name); };
  const buildAdd = kind => { const d = Sv.BUILDINGS[kind];
    const hereBad = kind === "hut" ? (Sv.hutHere(g) ? "You already have a hut here" : !Sv.sheltered(g) || Sv.caveHere(g, world) ? "Upgrade a shelter: build one here first" : "")
      : kind === "storage" ? (Sv.storeAt(g, g.x, g.y) ? "You already have a storage pit here" : (g.stores || []).length >= d.max ? "You cannot keep up more than " + d.max + " storage pits" : "")
      : kind === "firepit" ? (Sv.firepitAt(g, g.x, g.y) ? "You already have a firepit here" : (g.firepits || []).length >= d.max ? "You cannot keep up more than " + d.max + " firepits" : "")
      : kind === "lookout" ? (Sv.lookoutAt(g, g.x, g.y) ? "You already have a lookout here" : (g.lookouts || []).length >= d.max ? "You cannot keep up more than " + d.max + " lookouts" : "")
      : kind === "bench" ? (Sv.benchAt(g, g.x, g.y) ? "You already have a workbench here" : (g.benches || []).length >= d.max ? "You cannot keep up more than " + d.max + " workbenches" : "")
      : (Sv.gardenAt(g, g.x, g.y) ? "You already have a garden plot here" : (g.gardens || []).length >= d.max ? "You cannot keep up more than " + d.max + " garden plots" : "");
    add(kind === "hut" ? "Upgrade shelter to a hut" : "Build a " + d.name, kind,
      Object.entries(d.make).map(([m, c]) => c + " " + m).join(", ") + "; " + d.info, buildWhy(kind, hereBad), kind === "hut" ? "upgrade my shelter to a hut" : "build a " + d.name); };
  // A recipe this item goes into: offered on each ingredient's menu, refused with the reason.
  const recipeAdd = () => {
    for (const [k, d] of Object.entries(Sv.RECIPES)) {
      const sets = d.alt || [d.needs];
      if (!sets.some(set => item in set)) continue;
      const missing = Sv.recipeMissing(g, k);
      add((k === "tea" ? "Brew " : k === "trailmix" ? "Mix " : "Cook ") + d.name, { act: "cook", item: k }, d.info,
        missing.length ? "Needs " + missing.map(m => m.n + " more " + m.item).join(" and ")
          : d.vessel && !Sv.canBoil(g) ? "Needs a pot or bamboo flask to boil in"
          : d.water && !Sv.waterCarried(g) && !Sv.waterAt(g, world, g.x, g.y) ? "Needs water: carry some or stand by a source"
          : d.fire && !Sv.fireNear(g) ? "Needs a fire next to you" : "",
        (k === "tea" ? "brew " : "cook ") + d.name);
    }
  };
  let info = "";
  if (item === "wood") {
    add("Light a campfire", "fire", W.fire + " wood, burns " + Sv.FIRE_TICKS + " hours",
      lack(W.fire) || (code === "W" ? "You cannot light a fire on water" : Sv.fireNear(g) ? "A fire is already burning here" : ["storm", "thunder"].includes(Sv.weatherOf(g)) && !Sv.sheltered(g, world) ? "The storm snuffs out an open fire: shelter first" : ""));
    add("Stoke the fire", "stoke", W.stoke + " wood, " + Sv.STOKE_TICKS + " hours more (done by itself when a fire next to you runs low)",
      lack(W.stoke) || (burning(g) ? "" : "No fire is burning"));
    add("Build a shelter", "shelter", W.shelter + " wood, on this tile",
      lack(W.shelter) || (Sv.caveHere(g, world) ? "The cave already shelters you here" : Sv.sheltered(g) ? "You already have a shelter here" : code === "R" ? "The rocks are too hard to build on" : code === "M" ? "The swamp is too wet to build on" : ""));
    add("Build a drying rack", "rack", W.rack + " wood, on this tile; dried food keeps about ten days",
      lack(W.rack) || (Sv.rackAt(g, g.x, g.y) ? "You already have a rack here" : (g.racks || []).length >= Sv.MAX_RACKS ? "You cannot keep up more than " + Sv.MAX_RACKS + " racks" : code === "R" ? "The rocks are too hard to build on" : code === "M" ? "The swamp is too wet to build on" : ""));
    buildAdd("hut"); buildAdd("storage"); buildAdd("lookout"); buildAdd("garden"); buildAdd("bench");
    add("Light a signal fire", "signal", W.signal + " wood, walks to the rocks first, once a day",
      ["rain", "storm", "thunder"].includes(Sv.weatherOf(g)) ? "The rain would drown it" : g.signalDays.includes(Sv.dayNum(g.time)) ? "You already lit a signal today" : lack(W.signal));
    for (const k of ["snare", "fishtrap"]) { const d = Sv.TRAPS[k];
      add("Set a " + d.name, { act: "set", item: k }, Object.entries(d.make).map(([m, c]) => c + " " + m).join(", ") + "; " + d.info + " (" + d.uses + " checks)",
        Object.entries(d.make).some(([m, c]) => g.inv[m] < c) ? "Needs " + Object.entries(d.make).map(([m, c]) => c + " " + m).join(" and ") : Sv.trapAt(g, g.x, g.y) ? "You already have a trap here" : (g.traps || []).length >= Sv.MAX_TRAPS ? "You cannot keep up more than " + Sv.MAX_TRAPS + " traps" : "", "set a " + d.name); }
    if ((g.traps || []).length) add("Check traps", "check", "take any catch and reset; a catch left too long may be robbed", "", "check the traps");
    add("Carve a spear", "spear", W.spear + " wood, better fishing and hunting (" + Sv.TOOLS.spear.uses + " uses)",
      lack(W.spear) || (Sv.hasTool(g, "spear") ? "You already have a spear (" + Sv.toolUses(g, "spear") + " uses left)" : ""));
    info = "You carry " + n + " wood. A campfire takes " + W.fire + ", a shelter " + W.shelter + ", a drying rack " + W.rack + ", a spear " + W.spear + " and a signal fire " + W.signal + ". With leaves it also makes traps, and buildings: a hut upgrades a shelter (6 wood, 4 leaves, 1 hide), a storage pit keeps food at half ageing, a lookout spots places and weather, a garden plot grows berries, and a workbench (4 wood, 2 stones) is where advanced tools and arrows are made. A saw turns chopping into planks, which pay a building's wood share.";
  } else if (Sv.ITEMS[item].eat && !Sv.ITEMS[item].eat.cooksTo) {
    if (item === "cooked") add("Cook all raw food", "cook", "turns raw food into cooked food", Sv.raw(g) < 1 ? "You have nothing raw to cook" : burning(g) ? "" : "No fire is burning");
    if (item === "dried") add("Collect dried food", "collect", "take what has dried on the rack", (g.drying || []).some(d => g.time >= d.done) ? "" : (g.drying || []).length ? "Nothing on the rack is ready yet" : "Nothing is drying on a rack");
    add("Eat", { act: "eat", item }, "+" + E[item].gain + " hunger", none || notHungry, "eat " + ITEM_NAMES[item].toLowerCase());
    if (Sv.dogPresent(g)) add("Feed the dog", { act: "feed", item }, "one portion; wins trust, keeps him fed", none || (Sv.dogOf(g).hunger > 85 ? "The dog is full" : ""), "feed the dog " + item);
    add("Stash food in the pit", "stash", "ages at half rate in a storage pit", (g.stores || []).length ? none : "You need a storage pit first", "stash food in the pit");
    if (Sv.storedFood(g)) add("Fetch stored food", "retrieve", Sv.storedFood(g) + " portions in the pit", "", "retrieve food from the pit");
    if (item === "berries") {
      add("Plant berries", "plant", Sv.PLANT_BERRIES + " berries; ripe in about three days, harvest " + Sv.GARDEN_YIELD, (g.gardens || []).some(t => t.planted == null) ? (n < Sv.PLANT_BERRIES ? "Needs " + Sv.PLANT_BERRIES + " berries (you have " + n + ")" : "") : "You need an empty garden plot first", "plant berries");
      if ((g.gardens || []).some(t => Sv.gardenRipe(g, t))) add("Harvest the garden", "harvest", Sv.GARDEN_YIELD + " portions of berries", "", "harvest the garden");
    }
    recipeAdd();
    info = "You carry " + n + (item === "cooked" ? " cooked portions. " : " " + ITEM_NAMES[item].toLowerCase() + ". ") + "Each one restores " + E[item].gain + " hunger"
      + (Sv.ITEMS[item].eat.thirst ? " and " + Sv.ITEMS[item].eat.thirst + " thirst" : "") + (Sv.ITEMS[item].eat.warmth ? " and warms you" : "")
      + (Sv.ITEMS[item].eat.care ? ". It is a remedy: eaten while ill, rest does more good for a while" : "")
      + (Sv.ITEMS[item].eat.wellFed ? ". A proper meal: it leaves you well-fed" : "") + ""
      + (Sv.spoiled(g, item) ? ", but the oldest has sat too long and smells off." : " and is safe to eat.")
      + (item === "dried" ? " It keeps for about ten days." : item === "salted" ? " Salted, it keeps about twenty days: the longest store there is, and good raft provisions." : item === "cooked" ? " Cooked food turns after a couple of days; dried food keeps far longer." : item === "berries" ? " Berries keep about three days." : "")
      + hungerNow;
  } else if (Sv.ITEMS[item].eat) {
    // What the character knows about the risk: someone who knows raw food is dangerous gets the odds (and a warning about old stock);
    // anyone else can only judge by looks and smell.
    const know = Sv.knows(g, "cook"), risk = Sv.foodRisk(g, item), old = Sv.spoiled(g, item), turned = old ? " It has been in your pack for over a day and smells off." : "";
    add("Eat raw", { act: "eat", item }, "+" + E[item].gain + " hunger, " + (know ? odds(risk) + " chance of illness" : "you are not sure it is safe"), none || notHungry, "eat raw " + item);
    if (Sv.dogPresent(g)) add("Feed the dog", { act: "feed", item }, "one portion; wins trust, keeps him fed", none || (Sv.dogOf(g).hunger > 85 ? "The dog is full" : ""), "feed the dog " + item);
    add("Cook all raw food", "cook", "at a fire, then +" + E[Sv.ITEMS[item].eat.cooksTo].gain + " hunger each and safe", Sv.raw(g) < 1 ? "You have nothing raw to cook" : burning(g) ? "" : "No fire is burning");
    add("Hang to dry", "dry", "on a rack, about a day of dry weather; keeps about ten days dried", Sv.raw(g) < 1 ? "You have nothing raw to dry" : (g.racks || []).length ? "" : "You need a drying rack first");
    add("Salt it", "cure", "1 salt cures 3 portions; salted food keeps about twenty days", Sv.raw(g) < 1 ? "You have nothing raw to salt" : g.inv.salt >= Math.ceil(Sv.raw(g) / 3) ? "" : "Needs " + Math.ceil(Sv.raw(g) / 3) + " salt (you have " + g.inv.salt + "; boil seawater at the shore)", "salt the food");
    add("Stash food in the pit", "stash", "ages at half rate in a storage pit", (g.stores || []).length ? none : "You need a storage pit first", "stash food in the pit");
    recipeAdd();
    info = "You carry " + n + " raw " + item + ". Eaten raw it restores " + E[item].gain + " hunger, but " + (know ? "you know it can make you ill, about " + odds(risk) + " times." : "you cannot say whether it is safe.") + turned
      + " Cooked at a fire it is safe and restores " + E[Sv.ITEMS[item].eat.cooksTo].gain + ". Raw " + item + " rots after about " + Math.round(Sv.ITEMS[item].life.gone / 24) + " days; dried on a rack it keeps about ten, salted about twenty." + hungerNow;
  } else if (item === "leaves" || item === "hides" || item === "feathers") {
    const garments = Object.entries(Sv.GARMENTS).filter(([, d]) => d.make && d.make[item]);
    if (item === "leaves") {
      add("Make a bed", "bed", Sv.BED.leaves + " leaves, rest better on open ground",
        lack0(Sv.BED.leaves) || (Sv.bedHere(g) ? "You already have a bed here" : code === "R" ? "The rocks are too hard" : code === "M" ? "The swamp is too wet" : code === "W" ? "You cannot make a bed on water" : ""));
    }
    for (const [key, d] of garments) {
      const recipe = Object.entries(Sv.garmentMake(g, key)), lacking = recipe.find(([m, c]) => g.inv[m] < c);
      add("Make a " + d.name, { act: "make", item: key }, recipe.map(([m, c]) => c + " " + m).join(", ") + ", " + Math.round(d.warm * 100) + "% warmer, sheds " + Math.round(d.rain * 100) + "% of rain",
        (lacking ? "Needs " + lacking[1] + " " + lacking[0] + " (you have " + g.inv[lacking[0]] + ")" : "") || (g.worn[d.slot] === key || (g.gear || []).includes(key) ? "You already have a " + d.name : ""), "make a " + d.name);
    }
    if (item === "leaves") {
      const t = Sv.TOOLS.line, left = Sv.toolUses(g, "line"), mend = Sv.repairCost(g, "line");
      if (mend) add("Mend your fishing line", { act: "repair", item: "line" }, "2 leaves; " + left + " of " + t.uses + " uses left", lack0(2), "mend my fishing line");
      else add((left === 0 ? "Remake a " : "Make a ") + "fishing line", { act: "make", item: "line" }, "4 leaves, 1 wood; fishing is 15% likelier (" + t.uses + " uses)",
        left > 0 ? "You already have one (" + left + " uses left)" : lack0(4) || (g.inv.wood < 1 ? "Needs 1 wood (you have " + g.inv.wood + ")" : ""), "make a fishing line");
    }
    if (item === "leaves") { toolAdd("rod"); toolAdd("bow");
      add("Make rope", { act: "make", item: "rope" }, "4 leaves; lashes buildings (pays their leaf share) and raft parts", lack0(4), "make rope");
      add("Make a torch", { act: "make", item: "torch" }, "1 wood and 2 leaves; carried flame for the dark", lack0(2) || (g.inv.wood < 1 ? "Needs 1 wood (you have " + g.inv.wood + ")" : ""), "make a torch"); }
    if (item === "feathers") { toolAdd("needle"); add("Make arrows", { act: "make", item: "arrows" }, "1 wood and 1 feather make 3 arrows at a workbench", n < 1 || g.inv.wood < 1 ? "Needs 1 wood and 1 feather" : Sv.benchHere(g) ? "" : "Needs a workbench: stand at one", "make arrows"); }
    if (item === "leaves" || item === "hides") { buildAdd("hut"); if (item === "leaves") { buildAdd("lookout"); buildAdd("garden"); } }
    info = "You carry " + n + " " + item + ". " + (item === "feathers" ? "Feathers come from birds' nests and hunted birds; six of them and two leaves sew a feather cloak, warm and rain-shedding, one with leaves makes a sewing kit that halves garment costs, and one with wood fletches 3 arrows at a workbench. " : item === "leaves" ? "A bed of leaves makes sleeping on open ground bearable (a shelter already has a floor), twisted leaves make a fishing line, and leaves string a fishing rod or a bow at a workbench. " : "Hides come from deer, boar and goats. ")
      + "Garments keep the cold out and the rain off, and wear thin with work and foul weather; heavy ones are hot at midday.";
  } else if (Sv.ITEMS[item].holds) {
    const cap = Sv.waterCap(g), w = Sv.carried(g), know = Sv.knows(g, "boil"), risk = Sv.sickRisk(g, w.risk);
    add("Fill containers", "fill", "at the shore, the spring, in a swamp, or in rain", none || (cap > w.clean + w.dirty ? "" : "Your containers are already full"));
    add("Drink", "drink", "clean water first, then a source, then dirty", "");
    add("Boil carried water", { act: "drink", boil: true }, "at a fire; dirty water becomes clean", !w.dirty ? "You carry no dirty water" : Sv.canBoil(g) ? "" : "Needs a pot or bamboo flask: a shell cannot boil it", "boil water");
    info = "You carry " + n + " " + ITEM_NAMES[item].toLowerCase() + (n > 1 ? "s" : "") + ". It holds " + Sv.ITEMS[item].holds + " drink" + (Sv.ITEMS[item].holds > 1 ? "s" : "") + (Sv.ITEMS[item].boils ? " and can boil water over a fire. " : "; a shell carries water but cannot boil it. ")
      + "Right now you carry " + w.clean + " clean and " + w.dirty + " dirty of " + cap + " drinks. "
      + (w.dirty ? know ? "The dirty water can make you ill, about " + odds(risk) + " times, unless you boil it first." : "You cannot say whether the dirty water is safe; boiling it would settle it."
        : "Fill it at the shore or in a swamp and the water stays dirty until boiled; spring water and rain caught in it count clean.")
      + " Right now your thirst is " + Sv.needLabel(Math.round(g.thirst)) + ".";
  } else if (item === "bamboo") {
    add("Make a bamboo flask", { act: "make", item: "flask" }, "1 bamboo and 1 leaves; holds 2 drinks",
      g.inv.flask ? "You already have a bamboo flask" : lack0(1) || (g.inv.leaves < 1 ? "Needs 1 leaves (you have " + g.inv.leaves + ")" : ""), "make a flask");
    info = "You carry " + n + " bamboo. Foraging in the forest turns it up. A length of it, stopped with leaves, makes a flask that holds 2 drinks and can boil water over a fire.";
  } else if (item === "stones") {
    for (const k of ["axe", "knife", "hammer", "saw", "shovel", "mortar"]) toolAdd(k);
    add("Make a clay pot", { act: "make", item: "pot" }, "3 stones; holds 4 drinks", g.inv.pot ? "You already have a clay pot" : lack0(3), "make a clay pot");
    buildAdd("firepit"); buildAdd("storage"); buildAdd("bench");
    const held = Object.keys(Sv.TOOLS).filter(k => Sv.hasTool(g, k)).map(k => Sv.TOOLS[k].name + " (" + Sv.toolUses(g, k) + " uses left)");
    info = "You carry " + n + " stones. Four stones ring a firepit whose fires burn longer and light in a storm, stones line a storage pit, and 4 wood and 2 stones build a workbench. Knapped stone makes a stone axe (2 stones, 1 wood; chop brings in one more wood) and a stone knife (2 stones; a kill gives more meat and hides) by hand, and 3 stones make a clay pot. At a workbench, stone also makes a hammer (building two ticks faster), a saw (planks from chopping), a shovel (clay, faster digging) and a mortar (medicine from herbs). Tools wear out with use; mend one for about half its recipe before it breaks."
      + (held.length ? " You have a " + held.join(", a ") + "." : "");
  } else if (item === "herbs") {
    add("Treat wounds", "treat", "uses 1 medicine first, else 1 herb", none || (g.injury || g.illness ? "" : "You are not hurt or ill"));
    if (Sv.dogPresent(g) && Sv.dogOf(g).injury > 0) add("Treat the dog", { act: "treat", item: "dog" }, "binds his wound", none, "treat the dog");
    add("Make medicine", { act: "make", item: "medicine" }, "grind 2 herbs in a mortar; treats injury and illness together", n < 2 ? "Needs 2 herbs (you have " + n + ")" : Sv.hasTool(g, "mortar") ? "" : "Needs a mortar (made at a workbench)", "make medicine");
    recipeAdd();
    info = "You carry " + n + " herbs. Brewed with water in a pot or flask they make herb tea, a remedy for illness. One treats an injury or an illness; two ground in a mortar make medicine that treats both together. Foraging finds them, most often in swamps.";
  } else if (item === "planks") {
    buildAdd("hut"); buildAdd("storage"); buildAdd("lookout"); buildAdd("garden"); buildAdd("bench");
    add("Make raft parts", { act: "make", item: "raftpart" }, "2 planks, 1 rope and 2 wood at a workbench; 3 parts assemble a raft", n < 2 || g.inv.rope < 1 || g.inv.wood < 2 ? "Needs 2 planks, 1 rope and 2 wood" : Sv.benchHere(g) ? "" : "Needs a workbench: stand at one", "make raft parts");
    info = "You carry " + n + " planks, sawn while chopping with a saw. Planks pay the wood share of any building, and are spent before logs. With rope and wood at a workbench they also become raft parts.";
  } else if (item === "clay") {
    add("Make clay bricks", { act: "make", item: "bricks" }, "2 clay make 2 bricks; bricks pay the stone share of a building", n < 2 ? "Needs 2 clay (you have " + n + ")" : "", "make clay bricks");
    info = "You carry " + n + " clay, dug from a swamp or wet shore sand (a shovel digs faster and deeper). Two lumps shape into 2 bricks.";
  } else if (item === "bricks") {
    buildAdd("firepit"); buildAdd("storage"); buildAdd("bench");
    info = "You carry " + n + " clay bricks. Bricks pay the stone share of any building, and are spent before stones.";
  } else if (item === "arrows") {
    add("Make arrows", { act: "make", item: "arrows" }, "1 wood and 1 feather make 3 arrows at a workbench", g.inv.wood < 1 || g.inv.feathers < 1 ? "Needs 1 wood and 1 feather" : Sv.benchHere(g) ? "" : "Needs a workbench: stand at one", "make arrows");
    info = "You carry " + n + " arrows. With a bow, a hunt is likelier and nothing charges or bites: the shot is taken from a distance, one arrow a hunt.";
  } else if (item === "medicine") {
    add("Treat wounds", "treat", "uses 1 medicine: injury and illness together", none || (g.injury || g.illness ? "" : "You are not hurt or ill"));
    add("Make medicine", { act: "make", item: "medicine" }, "grind 2 herbs in a mortar", g.inv.herbs < 2 ? "Needs 2 herbs (you have " + g.inv.herbs + ")" : Sv.hasTool(g, "mortar") ? "" : "Needs a mortar (made at a workbench)", "make medicine");
    info = "You carry " + n + " medicine, ground from herbs in a mortar. One dose eases an injury and an illness together, better than a raw herb.";
  } else if (item === "rope") {
    add("Make raft parts", { act: "make", item: "raftpart" }, "2 planks, 1 rope and 2 wood at a workbench; 3 parts assemble a raft", n < 1 || g.inv.planks < 2 || g.inv.wood < 2 ? "Needs 2 planks, 1 rope and 2 wood" : Sv.benchHere(g) ? "" : "Needs a workbench: stand at one", "make raft parts");
    if (g.raft && g.raft.hull < 100) add("Mend the raft", "raft", "1 raft part and 1 rope at the raft", n < 1 || g.inv.raftpart < 1 ? "Needs 1 raft part and 1 rope" : "", "mend the raft");
    if (g.raft && Sv.raftSize(g) === 1) add("Enlarge the raft", "enlarge", "2 raft parts and 1 rope at a sound raft; room for three", g.raft.hull < 100 ? "Mend her first" : n < 1 || g.inv.raftpart < 2 ? "Needs 2 raft parts and 1 rope" : "", "enlarge the raft");
    buildAdd("hut"); buildAdd("lookout"); buildAdd("garden");
    info = "You carry " + n + " rope, twisted from leaves. Rope lashes a building where leaves would bind (it pays the leaf share, spent first), and with planks and wood at a workbench it becomes raft parts.";
  } else if (item === "salt") {
    add("Salt raw food", "cure", "1 salt cures 3 portions; salted food keeps about twenty days", Sv.raw(g) < 1 ? "You have nothing raw to salt" : n >= Math.ceil(Sv.raw(g) / 3) ? "" : "Needs " + Math.ceil(Sv.raw(g) / 3) + " salt (you have " + n + ")", "salt the food");
    recipeAdd();
    info = "You carry " + n + " salt, boiled down from seawater in a clay pot at the shore. Rubbed into raw food it keeps it about twenty days, far longer than drying, with no rack or fire needed.";
  } else if (item === "torch") {
    add("Light a torch", "light", "carried flame for about 10 ticks: lights the dark, keeps predators mostly off, makes the cave safe", none || (Sv.torchLit(g) ? "A torch is already burning" : ""), "light a torch");
    add("Make a torch", { act: "make", item: "torch" }, "1 wood and 2 leaves", g.inv.wood < 1 || g.inv.leaves < 2 ? "Needs 1 wood and 2 leaves" : "", "make a torch");
    info = "You carry " + n + " torch" + (n > 1 ? "es" : "") + ". Lit, a torch is a small fire in the hand for about 10 ticks: work in the dark goes as by a fire, night predators keep mostly off, and the cave is safe to search. Rain, storm and sleep put it out." + (Sv.torchLit(g) ? " One burns now (" + (g.torchUntil - g.time) + " ticks left)." : "");
  } else if (item === "mirror") {
    add("Flash the mirror", "flash", "at a passing ship, clear daylight, from the rocks or a lookout; odds about " + Math.round(Sv.mirrorOdds(g) * 100) + "% in this sky",
      !Sv.mirrorSky(g) ? "Needs clear daylight (calm, clear or heat, not night)" : g.mirrorDay === Sv.dayNum(g.time) ? "Already flashed today" : g.signalDays.includes(Sv.dayNum(g.time)) ? "A ship already saw your signal today" : "", "flash the mirror");
    info = "You carry " + n + " signal mirror" + (n > 1 ? "s" : "") + ", a shell polished bright at a workbench. On a clear day when a ship passes, flash it from the rocks or a lookout: a seen flash counts like a seen signal fire, and three seen days bring rescue. " + Sv.shipHint(g).text;
  } else if (item === "raftpart") {
    add("Assemble the raft", "raft", Sv.RAFT_PARTS + " parts lashed together on the shore, room for two", g.raft ? "You already have a raft" : n < Sv.RAFT_PARTS ? "Needs " + Sv.RAFT_PARTS + " raft parts (you have " + n + ")" : "", "build a raft");
    if (g.raft && Sv.raftSize(g) === 1) add("Enlarge the raft", "enlarge", "2 raft parts and 1 rope at a sound raft; room for three", g.raft.hull < 100 ? "Mend her first" : n < 2 || g.inv.rope < 1 ? "Needs 2 raft parts and 1 rope" : "", "enlarge the raft");
    if (g.raft) add("Launch the raft", "launch", "sail for rescue, room for " + Sv.raftCapacity(g) + "; odds about " + Math.round(Sv.raftOdds(g) * 100) + "% in this weather with what you carry", "", "launch the raft");
    info = "You carry " + n + " raft part" + (n > 1 ? "s" : "") + ", made at a workbench from planks, rope and wood. " + Sv.RAFT_PARTS + " parts assemble a raft on the shore with room for two; two more parts and rope enlarge her for three. Launching sails for rescue at the sea's mercy, where signal fires are the safe road.";
  } else info = "You carry " + n + " " + ITEM_NAMES[item].toLowerCase() + ".";
  const get = GATHER[item];
  if (get) add(get[0], get[1], get[2]);
  return { item, title: ITEM_NAMES[item], count: n, info, actions: acts };
}

