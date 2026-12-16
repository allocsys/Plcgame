// What a tap (or Enter) on a map tile means, and how a tile is read out, as plain data: no DOM, no run. The app runs the result.
// action(g, world, {i, j}) -> null | { kind: "craft" } | { kind: "plan", steps, label } | { kind: "go", cmd }
// describe(g, world, {i, j}) -> the line read to screen readers when the keyboard cursor lands on a tile.
(function () {
  "use strict";
  const node = typeof module !== "undefined" && module.exports;
  const Survival = node ? require("./survival.js") : globalThis.Survival;

  function action(g, world, t) {
    if (t.i == g.x && t.j == g.y) return { kind: "craft" }; // tap yourself: make and use
    const code = Survival.tile(world, t.i, t.j), go = (x, y) => ({ act: "goto", x, y });
    if (code == "W") { // tap water: walk to the nearest shore tile beside it and drink
      const d = ([a, b]) => Math.abs(a - g.x) + Math.abs(b - g.y), shore = [[1, 0], [-1, 0], [0, 1], [0, -1]].map(([a, b]) => [t.i + a, t.j + b]).filter(([a, b]) => Survival.walkable(world, a, b)).sort((p, q) => d(p) - d(q))[0];
      return shore ? { kind: "plan", steps: [go(shore[0], shore[1]), { act: "drink" }], label: "drink" } : null;
    }
    if (!Survival.walkable(world, t.i, t.j)) return null;
    { const d = Survival.dogOf(g); // tap the dog: feed him if you carry food, else call a staying dog, else go to him
      if (Survival.dogPresent(g) && d.x === t.i && d.y === t.j) {
        if (Survival.dogFood(g) && d.hunger <= 85) return { kind: "plan", steps: [{ act: "feed" }], label: "feed the dog" };
        if (d.state === "tamed" && !d.following) return { kind: "plan", steps: [{ act: "call" }], label: "call " + d.name };
        return { kind: "go", cmd: go(t.i, t.j) };
      } }
    const site = Survival.siteAt(world, t.i, t.j);
    if (site && Survival.seenSite(g, site.kind)) // tap a found place: walk there and search it (the spring: drink)
      return site.kind === "spring" ? { kind: "plan", steps: [go(t.i, t.j), { act: "drink" }], label: "drink from the spring" }
        : { kind: "plan", steps: [go(t.i, t.j), { act: "search", item: site.kind }], label: "search " + Survival.SITES[site.kind].title };
    if ((g.huts || []).includes(t.i + "," + t.j)) return { kind: "plan", steps: [go(t.i, t.j), { act: "sleep" }], label: "sleep in the hut" }; // tap a hut: walk there and sleep
    const pit = Survival.storeAt(g, t.i, t.j);
    if (pit) { // tap a storage pit: fetch food when hungry or empty-handed, else stash what you carry
      if (Survival.storedCount(pit) > 0 && (g.hunger < 60 || !Survival.FOOD.some(k => g.inv[k] > 0))) return { kind: "plan", steps: [go(t.i, t.j), { act: "retrieve" }], label: "fetch stored food" };
      if (Survival.FOOD.some(k => g.inv[k] > 0) && Survival.storedCount(pit) < Survival.STORE_CAP) return { kind: "plan", steps: [go(t.i, t.j), { act: "stash" }], label: "stash food in the pit" };
      return { kind: "go", cmd: go(t.i, t.j) };
    }
    if (Survival.firepitAt(g, t.i, t.j)) { // tap a firepit: light a fire in it, or feed the one burning
      const burning = (g.fires || []).some(f => f.until > g.time && Math.abs(f.x - t.i) + Math.abs(f.y - t.j) <= 1);
      return { kind: "plan", steps: [go(t.i, t.j), { act: burning ? "stoke" : "fire" }], label: burning ? "stoke the fire" : "light a fire in the pit" };
    }
    { const grave = (g.camps || []).find(c => c.found && c.x === t.i && c.y === t.j); // tap a grave: walk there and pay respects
      if (grave) return grave.respectsDay === Survival.dayNum(g.time)
        ? { kind: "go", cmd: go(t.i, t.j), label: "go to " + grave.who + "'s grave" }
        : { kind: "plan", steps: [go(t.i, t.j), { act: "respects" }], label: "pay respects at " + grave.who + "'s grave" }; }
    if (Survival.lookoutAt(g, t.i, t.j)) return { kind: "plan", steps: [go(t.i, t.j), { act: "climb" }], label: "climb the lookout" };
    if (Survival.benchAt(g, t.i, t.j)) return { kind: "go", cmd: go(t.i, t.j), label: "go to the workbench" }; // tap a bench: walk there, then craft standing at it
    if (g.raft && g.raft.x == t.i && g.raft.y == t.j) return { kind: "go", cmd: go(t.i, t.j), label: "go to the raft" }; // tap the raft: walk there; launching is never a tap
    const plot = Survival.gardenAt(g, t.i, t.j);
    if (plot) {
      if (Survival.gardenRipe(g, plot)) return { kind: "plan", steps: [go(t.i, t.j), { act: "harvest" }], label: "harvest the garden" };
      if (plot.planted == null && g.inv.berries >= Survival.PLANT_BERRIES) return { kind: "plan", steps: [go(t.i, t.j), { act: "plant" }], label: "plant berries" };
      return { kind: "go", cmd: go(t.i, t.j) };
    }
    if (Survival.trapAt(g, t.i, t.j)) return { kind: "plan", steps: [go(t.i, t.j), { act: "check" }], label: "check the trap" }; // tap a trap: walk there and check it
    if (Survival.rackAt(g, t.i, t.j)) { // tap a rack: collect what has dried, else hang the raw food you carry
      if ((g.drying || []).some(d => d.x == t.i && d.y == t.j && g.time >= d.done)) return { kind: "plan", steps: [go(t.i, t.j), { act: "collect" }], label: "collect dried food" };
      if (Survival.raw(g) > 0) return { kind: "plan", steps: [go(t.i, t.j), { act: "dry" }], label: "hang food to dry" };
    }
    const animal = Survival.animalAt(world, t.i, t.j);
    if (animal === "crab") return { kind: "plan", steps: [go(t.i, t.j), { act: "forage", want: { item: "crab", n: 1 } }], label: "gather crabs" }; // tap crabs: walk there and gather them
    if (animal === "bird") return { kind: "plan", steps: [go(t.i, t.j), { act: "forage", want: { item: "eggs", n: 1 } }], label: "gather eggs" }; // tap a nest: eggs and feathers, not a hunt
    if (animal && Survival.ANIMALS[animal].hunt != null) return { kind: "plan", steps: [go(t.i, t.j), { act: "hunt" }], label: "hunt the " + animal }; // tap prey: walk there and hunt it
    if (code == "F") return { kind: "plan", steps: [go(t.i, t.j), { act: "chop" }], label: "chop wood" }; // tap a tree: walk there and chop
    if (code == "R" || code == "H") return { kind: "plan", steps: [go(t.i, t.j), { act: "gather" }], label: "gather stones" }; // tap rocks or hills: walk there and gather stones
    return { kind: "go", cmd: go(t.i, t.j) };
  }
  const SPENT = { forage: "picked clean", chop: "no wood left", fish: "fished out", hunt: "no game", gather: "no loose stones", dig: "clay dug out" };
  function describe(g, world, { i, j }) {
    const here = i == g.x && j == g.y, a = Survival.animals(world).find(a => a.x == i && a.y == j);
    const site = Survival.siteAt(world, i, j), place = site && Survival.seenSite(g, site.kind) ? ", " + Survival.SITES[site.kind].name + (site.kind === "wreck" && Survival.siteState(g, site.kind).looted ? ", searched" : "") : "";
    const trap = Survival.trapAt(g, i, j), hut = (g.huts || []).includes(i + "," + j) ? ", hut" : (g.shelters || []).includes(i + "," + j) ? ", shelter" : "";
    const pit = Survival.storeAt(g, i, j), store = pit ? ", storage pit holding " + Survival.storedCount(pit) + " of " + Survival.STORE_CAP + " portions" : "";
    const firepit = Survival.firepitAt(g, i, j) ? ", stone firepit" : "", lookout = Survival.lookoutAt(g, i, j) ? ", lookout platform" : "";
    const plot = Survival.gardenAt(g, i, j), garden = plot ? ", garden plot" + (plot.planted == null ? ", empty" : Survival.gardenRipe(g, plot) ? " with ripe berries" : " with berries growing") : "";
    const bench = Survival.benchAt(g, i, j) ? ", workbench" : "";
    const graveC = (g.camps || []).find(c => c.found && c.x == i && c.y == j);
    const grave = graveC ? ", " + graveC.who + "'s grave, carved \"" + graveC.who + " — " + graveC.days + " day" + (graveC.days > 1 ? "s" : "") + ", " + graveC.cause + "\"" : "";
    const dg = Survival.dogOf(g), dog = Survival.dogPresent(g) && dg.x == i && dg.y == j ? ", " + (dg.state === "wild" ? "a wild dog" : dg.name + " the dog") : "";
    const raft = g.raft && g.raft.x == i && g.raft.y == j ? ", your raft, hull " + g.raft.hull + " of 100" : "";
    const rack = Survival.rackAt(g, i, j) ? ", drying rack" + ((g.drying || []).some(d => d.x == i && d.y == j && g.time >= d.done) ? " with dried food ready" : (g.drying || []).some(d => d.x == i && d.y == j) ? " with food drying" : "") : "";
    return Survival.TERRAIN[Survival.tile(world, i, j)].name + place + (a ? ", " + (a.kind === "bird" ? "bird's nest" : a.kind === "crab" ? "crabs" : a.kind) : "") + (trap ? ", " + Survival.TRAPS[trap.kind].name + " set" : "") + hut + store + firepit + lookout + garden + bench + raft + rack + grave + dog + ["forage", "chop", "fish", "hunt", "gather", "dig"].filter(k => Survival.spent(g, k, i, j)).map(k => ", " + SPENT[k]).join("") + (here ? ", you are here. Enter to make and use" : "") + ", " + i + "," + j;
  }

  const api = { action, describe };
  if (node) module.exports = api; else globalThis.Tiles = api;
})();
