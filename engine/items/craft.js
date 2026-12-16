import Survival from "../index.js";
let __api;
// What the craft panel offers right now, as plain data: no DOM, icons are only names. The view draws one button per entry.
// options(g) -> [{ act, icon, name, cost, enabled }]; `act` is an act name or an act object ready for the engine to run.
(function () {
  "use strict";
  const costText = recipe => Object.entries(recipe).map(([m, n]) => n + " " + m).join(", ");
  const canPay = (g, recipe) => Object.entries(recipe).every(([m, n]) => g.inv[m] >= n);
  const WD = Survival.WOOD, RECIPES = [
    { act: "fire", icon: "flame", name: "Campfire", cost: WD.fire + " wood", ok: g => g.inv.wood >= WD.fire },
    { act: "shelter", icon: "tent", name: "Shelter", cost: WD.shelter + " wood, built on this tile", ok: g => Survival.buildHave(g.inv, "wood") >= WD.shelter },
    { act: "signal", icon: "signal", name: "Signal fire", cost: WD.signal + " wood, at the rocks, once a day", ok: g => g.inv.wood >= WD.signal && !["rain", "storm", "thunder"].includes(Survival.weatherOf(g)) && !g.signalDays.includes(Survival.dayNum(g.time)) },
    { act: "cook", icon: "pot", name: "Cook", cost: "raw food, at a fire", ok: g => Survival.raw(g) > 0 },
    ...Object.entries(Survival.RECIPES).map(([k, d]) => ({ act: { act: "cook", item: k }, icon: Survival.ITEMS[k].icon,
      name: (k === "tea" ? "Brew " : k === "trailmix" ? "Mix " : "Cook ") + d.name, cost: d.info,
      ok: g => Survival.canRecipe(g, k) && (!d.vessel || Survival.canBoil(g)) && (!d.water || Survival.waterCarried(g) > 0) })),
    { act: "bed", icon: "bed", name: "Bed of leaves", cost: Survival.BED.leaves + " leaves, better rest on open ground", ok: g => g.inv.leaves >= Survival.BED.leaves && !Survival.sheltered(g) && !Survival.bedHere(g) },
    { act: "rack", icon: "rack", name: "Drying rack", cost: WD.rack + " wood, built on this tile", ok: g => Survival.buildHave(g.inv, "wood") >= WD.rack && !Survival.rackAt(g, g.x, g.y) && (g.racks || []).length < Survival.MAX_RACKS },
    { act: "dry", icon: "dried", name: "Hang food to dry", cost: "raw food, at a rack", ok: g => Survival.raw(g) > 0 && (g.racks || []).length > 0 },
    { act: "collect", icon: "dried", name: "Collect dried food", cost: "when the rack is ready", ok: g => (g.drying || []).some(d => g.time >= d.done) },
    ...Object.entries(Survival.TRAPS).map(([k, d]) => ({ act: { act: "set", item: k }, icon: d.icon, name: "Set a " + d.name, cost: Object.entries(d.make).map(([m, n]) => n + " " + m).join(", ") + "; " + d.info + " (" + d.uses + " checks)", ok: g => canPay(g, d.make) && (g.traps || []).length < Survival.MAX_TRAPS && !Survival.trapAt(g, g.x, g.y) })),
    { act: "check", icon: "snare", name: "Check traps", cost: "take any catch and reset it", ok: g => (g.traps || []).length > 0 },
    { act: "hearth", icon: "firepit", name: "Upgrade fireplace", cost: "clay hearth: 4 clay, 2 bricks; stone fireplace: 4 bricks, 4 stones, 2 planks — longer fires, less wood, wind and rain kept out",
      ok: g => { const lv = Survival.fireLevelAt(g, g.x, g.y); return lv >= 1 && lv < 3 && Survival.canPayBuild(g.inv, Survival.FIRE_LEVELS[lv + 1].make); } },
    ...Object.entries(Survival.BUILDINGS).map(([k, d]) => ({ act: k, icon: d.icon, name: k === "hut" ? "Upgrade shelter to a hut" : "Build a " + d.name, cost: costText(d.make) + "; " + d.info + " (planks pay for wood, bricks for stones, rope for leaves)", ok: g => Survival.canPayBuild(g.inv, d.make) && (k === "hut" ? (g.shelters || []).includes(g.x + "," + g.y) && !Survival.hutHere(g) : k === "storage" ? !Survival.storeAt(g, g.x, g.y) && (g.stores || []).length < d.max : k === "firepit" ? !Survival.firepitAt(g, g.x, g.y) && (g.firepits || []).length < d.max : k === "lookout" ? !Survival.lookoutAt(g, g.x, g.y) && (g.lookouts || []).length < d.max : k === "bench" ? !Survival.benchAt(g, g.x, g.y) && (g.benches || []).length < d.max : !Survival.gardenAt(g, g.x, g.y) && (g.gardens || []).length < d.max) })),
    { act: "expand", icon: "tent", name: "Expand tent (sleep more)", cost: "sleeps 2: 3 wood, 3 leaves; sleeps 3: 4 wood, 4 leaves, 1 hide — a lean-to wing per extra sleeper, at your shelter or hut",
      ok: g => (g.shelters || []).includes(g.x + "," + g.y) && Survival.tentCapAt(g, g.x, g.y) < 3 && Survival.canPayBuild(g.inv, Survival.TENT_EXPAND[Survival.tentCapAt(g, g.x, g.y) + 1]) },
    { act: "insulate", icon: "tent", name: "Insulate tent", cost: "leaf-and-hide lining: 4 leaves, 1 hide; clay-daubed double walls: 4 clay, 2 leaves, 1 hide — less cold and wet chill, better sleep",
      ok: g => (g.shelters || []).includes(g.x + "," + g.y) && Survival.tentInsAt(g, g.x, g.y) < 2 && Survival.canPayBuild(g.inv, Survival.TENT_INSULATE[Survival.tentInsAt(g, g.x, g.y)].make) },
    { act: "stash", icon: "chest", name: "Stash food in the pit", cost: "food you carry; ages at half rate there", ok: g => (g.stores || []).length > 0 && Survival.FOOD.some(k => g.inv[k] > 0) },
    { act: "retrieve", icon: "chest", name: "Fetch stored food", cost: "take it out of the pit, oldest first", ok: g => Survival.storedFood(g) > 0 },
    { act: "climb", icon: "lookout", name: "Climb the lookout", cost: "spot places, read sign, judge tomorrow's sky", ok: g => (g.lookouts || []).length > 0 },
    { act: "plant", icon: "garden", name: "Plant berries", cost: Survival.PLANT_BERRIES + " berries; ripe in about three days", ok: g => g.inv.berries >= Survival.PLANT_BERRIES && (g.gardens || []).some(t => t.planted == null) },
    { act: "harvest", icon: "berries", name: "Harvest the garden", cost: Survival.GARDEN_YIELD + " portions of berries when ripe", ok: g => (g.gardens || []).some(t => Survival.gardenRipe(g, t)) },
    ...Object.entries(Survival.SITES).map(([k, d]) => ({ act: { act: "search", item: k }, icon: k === "wreck" ? "boat" : k === "spring" ? "drop" : "tent", name: "Search " + d.title, cost: k === "wreck" ? "loot it once; broken timbers can hurt, worse in a storm" : k === "cave" ? "loose stones; risky in the dark without a fire" : "clean water that never runs dry", ok: g => Survival.seenSite(g, k) && !(k === "wreck" && Survival.siteState(g, k).looted) })),
    { act: "fill", icon: "drop", name: "Fill containers", cost: "at the shore, in a swamp, or in rain", ok: g => Survival.waterCap(g) > Survival.waterCarried(g) },
    { act: { act: "drink", boil: true }, icon: "flask", name: "Boil carried water", cost: "dirty water you carry, at a fire; needs a pot or bamboo flask", ok: g => (g.water?.dirty || 0) > 0 && Survival.canBoil(g) },
    { act: "gather", icon: "stones", name: "Gather stones", cost: "at the rocks or hills", ok: () => true },
    { act: "dig", icon: "clay", name: "Dig clay", cost: "in a swamp or on wet shore sand; a shovel digs faster and deeper", ok: () => true },
    { act: "treat", icon: "herb", name: "Treat wounds", cost: "1 medicine (both injury and illness) or 1 herb, when injured or ill", ok: g => (g.inv.herbs > 0 || g.inv.medicine > 0) && (g.injury > 0 || g.illness > 0) },
    { act: "salt", icon: "salt", name: "Make salt", cost: "boil seawater in a clay pot over a fire at the shore; makes 2 salt", ok: g => g.inv.pot > 0 },
    { act: "cure", icon: "salted", name: "Salt raw food", cost: "1 salt cures 3 portions; salted food keeps about twenty days", ok: g => Survival.raw(g) > 0 && g.inv.salt >= Math.ceil(Survival.raw(g) / 3) },
    { act: "light", icon: "torch", name: "Light a torch", cost: "a torch from the pack; carried flame for about 10 ticks, rain puts it out", ok: g => g.inv.torch > 0 && !Survival.torchLit(g) },
    { act: "raft", icon: "raft", name: "Assemble / mend the raft", cost: "3 raft parts on the shore (room for two); mending a battered raft takes 1 part and 1 rope", ok: g => g.raft ? g.raft.hull < 100 && g.inv.raftpart >= 1 && g.inv.rope >= 1 : g.inv.raftpart >= Survival.RAFT_PARTS },
    { act: "enlarge", icon: "raft", name: "Enlarge the raft", cost: "2 raft parts and 1 rope at a sound raft; room for three, the whole party", ok: g => !!g.raft && Survival.raftSize(g) === 1 && g.raft.hull >= 100 && g.inv.raftpart >= 2 && g.inv.rope >= 1 },
    { act: "flash", icon: "mirror", name: "Flash the signal mirror", cost: "clear daylight on a ship day, from the rocks or a lookout; once a day, a seen flash counts like a signal fire", ok: g => g.inv.mirror > 0 && Survival.mirrorSky(g) && g.mirrorDay !== Survival.dayNum(g.time) && !g.signalDays.includes(Survival.dayNum(g.time)) },
    { act: "respects", icon: "spark", name: "Pay respects at the grave", cost: "at a predecessor's grave, once a day each: remembered, inspired, and their lesson", ok: g => (g.camps || []).some(c => c.found && c.respectsDay !== Survival.dayNum(g.time)) },
    { act: "launch", icon: "boat", name: "Launch the raft", cost: "sail for rescue; odds ride on weather, hull, load and supplies aboard, and the sea can take you", ok: g => !!g.raft }
  ];

  // Where an entry sits in the sheet: Build, Food and water, Make or Camp care (the default).
  const BUILD = new Set(["fire", "shelter", "signal", "bed", "rack", "hearth", "expand", "insulate", "raft", "enlarge", "launch", ...Object.keys(Survival.BUILDINGS)]);
  const FOOD = new Set(["cook", "dry", "collect", "cure", "salt", "fill", "stash", "retrieve", "plant", "harvest"]);
  const MAKE = new Set(["make", "repair", "wear", "strip", "spear", "light"]);
  function category(act) {
    const k = typeof act == "string" ? act : act.act;
    return BUILD.has(k) ? "Build" : FOOD.has(k) || (k == "drink" && act.boil) ? "Food and water" : MAKE.has(k) ? "Make" : "Camp care";
  }
  // The first clause of a cost line ("2 wood, 1 salt"; "raw food, at a fire") as short chips for the row; the rest stays in the detail text.
  const chips = cost => String(cost).split(/;| — /)[0].split(/, | and /).map(c => c.trim()).filter(Boolean).slice(0, 4);
  // What a locked entry is short of, when its cost names amounts of things you carry ("2 wood" with 1 in the pack).
  function missing(g, cost) {
    const short = [...String(cost).split(/;| — /)[0].matchAll(/(\d+) ([a-z]+)/g)].filter(([, n, m]) => m in g.inv && g.inv[m] < +n).map(([, n, m]) => "Needs " + (+n - g.inv[m]) + " more " + m);
    return short[0] || "Not possible here right now";
  }

  function options(g) {
    // Clothes you carry can be put on and worn ones taken off, so these entries depend on the pack.
    const G = Survival.GARMENTS, dress = [...(g.gear || []).map(k => ({ act: { act: "wear", item: k }, icon: "shirt", name: "Wear " + G[k].name, cost: "in your pack", ok: () => true })),
      ...Survival.SLOTS.filter(k => g.worn[k]).map(k => ({ act: { act: "strip", item: k }, icon: "shirt", name: "Take off " + G[g.worn[k]].name, cost: "it goes into your pack", ok: () => true }))];
    // Worked goods and garments depend on the pack (a bench to stand at, a mortar, a sewing kit's discount).
    const goods = Object.entries(Survival.ITEMS).filter(([, it]) => it.make).map(([k, it]) => {
      const locked = it.bench && !Survival.benchHere(g) ? "; needs a workbench" : it.mortar && !Survival.hasTool(g, "mortar") ? "; needs a mortar" : "";
      return { act: { act: "make", item: k }, icon: it.icon, name: "Make " + (it.holds ? "a " : "") + it.name.toLowerCase(),
        cost: costText(it.make) + (it.holds ? "; holds " + it.holds + " drinks" : "; makes " + (it.yields || 1)) + locked,
        ok: () => !locked && (!it.holds || !g.inv[k]) && canPay(g, it.make) };
    });
    const garments = Object.entries(G).filter(([, d]) => d.make).map(([k, d]) => {
      const recipe = Survival.garmentMake(g, k);
      return { act: { act: "make", item: k }, icon: "shirt", name: d.name.replace(/^./, c => c.toUpperCase()),
        cost: costText(recipe) + (Survival.hasTool(g, "needle") ? "; sewing kit halves the cloth" : ""),
        ok: () => canPay(g, recipe) && g.worn[d.slot] != k && !(g.gear || []).includes(k) };
    });
    // Tools: make one he has not got (or remake a broken one), mend one that is worn. Bench tools are locked
    // away from a workbench, with the reason shown; worn clothes can be mended too.
    const tools = Object.entries(Survival.TOOLS).flatMap(([k, t]) => {
      const left = Survival.toolUses(g, k), mend = Survival.repairCost(g, k), locked = t.bench && !Survival.benchHere(g) ? "; needs a workbench" : "";
      return [...(left > 0 ? [] : [{ act: k === "spear" ? "spear" : { act: "make", item: k }, icon: t.icon, name: (left === 0 ? "Remake a " : "Make a ") + t.name, cost: costText(t.make) + "; " + t.info + " (" + t.uses + " uses)" + locked, ok: () => !locked && canPay(g, t.make) }]),
        ...(mend ? [{ act: { act: "repair", item: k }, icon: t.icon, name: "Mend your " + t.name, cost: costText(mend) + "; " + left + " of " + t.uses + " uses left" + locked, ok: () => !locked && canPay(g, mend) }] : [])];
    });
    const mendClothes = [...new Set([...Survival.SLOTS.map(k => g.worn[k]).filter(Boolean), ...(g.gear || [])])]
      .flatMap(k => { const mend = Survival.repairCost(g, k); return mend ? [{ act: { act: "repair", item: k }, icon: "shirt", name: "Mend your " + G[k].name, cost: costText(mend) + (Survival.wearFactor(g, k) < 1 ? "; worn thin, half protection" : ""), ok: () => canPay(g, mend) }] : []; });
    // The dog, once he has come to camp: feed him, call him, tell him to stay, treat his wounds.
    const d = Survival.dogOf(g), dog = !Survival.dogPresent(g) ? [] : [
      { act: { act: "feed" }, icon: "dog", name: "Feed " + (d.state === "wild" ? "the wild dog" : d.name), cost: "one portion of food" + (d.state === "taming" ? "; trust " + Math.round(d.trust) + "/100" : ""), ok: () => !!Survival.dogFood(g) && d.hunger <= 85 },
      ...(d.state === "tamed" ? [
        { act: { act: "call" }, icon: "dog", name: "Call " + d.name, cost: d.following ? "already at your heels" : "he comes and follows", ok: () => !d.following || Survival.dogDist(g) > 1 },
        { act: { act: "stay" }, icon: "dog", name: "Tell " + d.name + " to stay", cost: "he waits here until called", ok: () => d.following && Survival.dogDist(g) <= 1 }] : []),
      ...(d.injury > 0 ? [{ act: { act: "treat", item: "dog" }, icon: "bandage", name: "Treat " + d.name, cost: "1 herbs or medicine", ok: () => g.inv.herbs > 0 || g.inv.medicine > 0 }] : [])];
    return [...RECIPES, ...dog, ...goods, ...garments, ...tools, ...mendClothes, ...dress].map(r => {
      const enabled = !!r.ok(g);
      return { act: r.act, icon: r.icon, name: r.name, cost: r.cost, enabled, cat: category(r.act), chips: chips(r.cost), missing: enabled ? "" : missing(g, r.cost) };
    });
  }

  const api = { options };
  __api = api;
})();
export default __api;
