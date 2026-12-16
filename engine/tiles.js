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
    const site = Survival.siteAt(world, t.i, t.j);
    if (site && Survival.seenSite(g, site.kind)) // tap a found place: walk there and search it (the spring: drink)
      return site.kind === "spring" ? { kind: "plan", steps: [go(t.i, t.j), { act: "drink" }], label: "drink from the spring" }
        : { kind: "plan", steps: [go(t.i, t.j), { act: "search", item: site.kind }], label: "search " + Survival.SITES[site.kind].title };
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
  const SPENT = { forage: "picked clean", chop: "no wood left", fish: "fished out", hunt: "no game", gather: "no loose stones" };
  function describe(g, world, { i, j }) {
    const here = i == g.x && j == g.y, a = Survival.animals(world).find(a => a.x == i && a.y == j);
    const site = Survival.siteAt(world, i, j), place = site && Survival.seenSite(g, site.kind) ? ", " + Survival.SITES[site.kind].name + (site.kind === "wreck" && Survival.siteState(g, site.kind).looted ? ", searched" : "") : "";
    const trap = Survival.trapAt(g, i, j), rack = Survival.rackAt(g, i, j) ? ", drying rack" + ((g.drying || []).some(d => d.x == i && d.y == j && g.time >= d.done) ? " with dried food ready" : (g.drying || []).some(d => d.x == i && d.y == j) ? " with food drying" : "") : "";
    return Survival.TERRAIN[Survival.tile(world, i, j)].name + place + (a ? ", " + (a.kind === "bird" ? "bird's nest" : a.kind === "crab" ? "crabs" : a.kind) : "") + (trap ? ", " + Survival.TRAPS[trap.kind].name + " set" : "") + rack + ["forage", "chop", "fish", "hunt", "gather"].filter(k => Survival.spent(g, k, i, j)).map(k => ", " + SPENT[k]).join("") + (here ? ", you are here. Enter to make and use" : "") + ", " + i + "," + j;
  }

  const api = { action, describe };
  if (node) module.exports = api; else globalThis.Tiles = api;
})();
