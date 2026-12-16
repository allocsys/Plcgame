// What the craft panel offers right now, as plain data: no DOM, icons are only names. The view draws one button per entry.
// options(g) -> [{ act, icon, name, cost, enabled }]; `act` is an act name or an act object ready for the engine to run.
(function () {
  "use strict";
  const node = typeof module !== "undefined" && module.exports;
  const Survival = node ? require("./survival.js") : globalThis.Survival;
  const WD = Survival.WOOD, RECIPES = [
    { act: "fire", icon: "flame", name: "Campfire", cost: WD.fire + " wood", ok: g => g.inv.wood >= WD.fire },
    { act: "shelter", icon: "tent", name: "Shelter", cost: WD.shelter + " wood, built on this tile", ok: g => g.inv.wood >= WD.shelter },
    { act: "signal", icon: "signal", name: "Signal fire", cost: WD.signal + " wood, at the rocks, once a day", ok: g => g.inv.wood >= WD.signal && !["rain", "storm", "thunder"].includes(Survival.weatherOf(g)) && !g.signalDays.includes(Survival.dayNum(g.time)) },
    { act: "cook", icon: "pot", name: "Cook", cost: "raw fish or meat, at a fire", ok: g => Survival.raw(g) > 0 },
    { act: "bed", icon: "bed", name: "Bed of leaves", cost: Survival.BED.leaves + " leaves, better rest on open ground", ok: g => g.inv.leaves >= Survival.BED.leaves && !Survival.sheltered(g) && !Survival.bedHere(g) },
    { act: "rack", icon: "rack", name: "Drying rack", cost: WD.rack + " wood, built on this tile", ok: g => g.inv.wood >= WD.rack && !Survival.rackAt(g, g.x, g.y) && (g.racks || []).length < Survival.MAX_RACKS },
    { act: "dry", icon: "dried", name: "Hang food to dry", cost: "raw fish or meat, at a rack", ok: g => Survival.raw(g) > 0 && (g.racks || []).length > 0 },
    { act: "collect", icon: "dried", name: "Collect dried food", cost: "when the rack is ready", ok: g => (g.drying || []).some(d => g.time >= d.done) },
    ...Object.entries(Survival.TRAPS).map(([k, d]) => ({ act: { act: "set", item: k }, icon: d.icon, name: "Set a " + d.name, cost: Object.entries(d.make).map(([m, n]) => n + " " + m).join(", ") + "; " + d.info + " (" + d.uses + " checks)", ok: g => canPay(g, d.make) && (g.traps || []).length < Survival.MAX_TRAPS && !Survival.trapAt(g, g.x, g.y) })),
    { act: "check", icon: "snare", name: "Check traps", cost: "take any catch and reset it", ok: g => (g.traps || []).length > 0 },
    ...Object.entries(Survival.SITES).map(([k, d]) => ({ act: { act: "search", item: k }, icon: k === "wreck" ? "boat" : k === "spring" ? "drop" : "tent", name: "Search " + d.title, cost: k === "wreck" ? "loot it once; broken timbers can hurt, worse in a storm" : k === "cave" ? "loose stones; risky in the dark without a fire" : "clean water that never runs dry", ok: g => Survival.seenSite(g, k) && !(k === "wreck" && Survival.siteState(g, k).looted) })),
    { act: "fill", icon: "drop", name: "Fill containers", cost: "at the shore, in a swamp, or in rain", ok: g => Survival.waterCap(g) > Survival.waterCarried(g) },
    { act: { act: "drink", boil: true }, icon: "flask", name: "Boil carried water", cost: "dirty water you carry, at a fire", ok: g => (g.water?.dirty || 0) > 0 },
    ...Object.entries(Survival.ITEMS).filter(([, it]) => it.make).map(([k, it]) => ({ act: { act: "make", item: k }, icon: it.icon, name: "Make a " + it.name.toLowerCase(), cost: Object.entries(it.make).map(([m, n]) => n + " " + m).join(", ") + "; holds " + it.holds + " drinks", ok: g => !g.inv[k] && Object.entries(it.make).every(([m, n]) => g.inv[m] >= n) })),
    ...Object.entries(Survival.GARMENTS).filter(([, d]) => d.make).map(([k, d]) => ({ act: { act: "make", item: k }, icon: "shirt", name: d.name.replace(/^./, c => c.toUpperCase()), cost: Object.entries(d.make).map(([m, n]) => n + " " + m).join(", "), ok: g => Object.entries(d.make).every(([m, n]) => g.inv[m] >= n) && g.worn[d.slot] != k && !(g.gear || []).includes(k) })),
    { act: "gather", icon: "stones", name: "Gather stones", cost: "at the rocks or hills", ok: () => true },
    { act: "treat", icon: "herb", name: "Treat wounds", cost: "1 herb, when injured or ill", ok: g => g.inv.herbs > 0 && (g.injury > 0 || g.illness > 0) }
  ];
  const costText = recipe => Object.entries(recipe).map(([m, n]) => n + " " + m).join(", ");
  const canPay = (g, recipe) => Object.entries(recipe).every(([m, n]) => g.inv[m] >= n);

  function options(g) {
    // Clothes you carry can be put on and worn ones taken off, so these entries depend on the pack.
    const G = Survival.GARMENTS, dress = [...(g.gear || []).map(k => ({ act: { act: "wear", item: k }, icon: "shirt", name: "Wear " + G[k].name, cost: "in your pack", ok: () => true })),
      ...Survival.SLOTS.filter(k => g.worn[k]).map(k => ({ act: { act: "strip", item: k }, icon: "shirt", name: "Take off " + G[g.worn[k]].name, cost: "it goes into your pack", ok: () => true }))];
    // Tools: make one he has not got (or remake a broken one), mend one that is worn. Worn clothes can be mended too.
    const tools = Object.entries(Survival.TOOLS).flatMap(([k, t]) => {
      const left = Survival.toolUses(g, k), mend = Survival.repairCost(g, k);
      return [...(left > 0 ? [] : [{ act: k === "spear" ? "spear" : { act: "make", item: k }, icon: t.icon, name: (left === 0 ? "Remake a " : "Make a ") + t.name, cost: costText(t.make) + "; " + t.info + " (" + t.uses + " uses)", ok: () => canPay(g, t.make) }]),
        ...(mend ? [{ act: { act: "repair", item: k }, icon: t.icon, name: "Mend your " + t.name, cost: costText(mend) + "; " + left + " of " + t.uses + " uses left", ok: () => canPay(g, mend) }] : [])];
    });
    const mendClothes = [...new Set([...Survival.SLOTS.map(k => g.worn[k]).filter(Boolean), ...(g.gear || [])])]
      .flatMap(k => { const mend = Survival.repairCost(g, k); return mend ? [{ act: { act: "repair", item: k }, icon: "shirt", name: "Mend your " + G[k].name, cost: costText(mend) + (Survival.wearFactor(g, k) < 1 ? "; worn thin, half protection" : ""), ok: () => canPay(g, mend) }] : []; });
    return [...RECIPES, ...tools, ...mendClothes, ...dress].map(r => ({ act: r.act, icon: r.icon, name: r.name, cost: r.cost, enabled: !!r.ok(g) }));
  }

  const api = { options };
  if (node) module.exports = api; else globalThis.Craft = api;
})();
