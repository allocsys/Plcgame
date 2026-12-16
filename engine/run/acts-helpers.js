// Shared helpers for the action entries (plan.md R4.1): gathering for a recipe, bench work,
// repair targets and the building() entry factory. D is the create() deps from actions.js.
export const createHelpers = (D) => {
  const { GARMENTS, TOOLS, BUILDINGS, repairCost } = D;
  // The next step to gather what a recipe lacks, or null when it is all in the pack (or nowhere to get it).
  // `what` names the thing being made or mended, for the line the player reads.
  const gatherFor = (c, E, recipe, what, build = false) => {
    const { s, w, inv, wood } = c, { atKind, findWhere, nearKind, tile } = E;
    const lack = Object.entries(recipe || {}).find(([m, n]) => (build ? E.buildHave(inv, m) : inv[m]) < n);
    if (!lack) return null;
    const [m, n] = lack, need = "You need " + n + " " + m + " for " + what + ", so you ";
    if (m === "wood") return wood(n, what);
    if (m === "stones") return nearKind(s, w, "stones") ? { act: "gather", why: need + "gather stones first." } : null;
    if (m === "hides") return nearKind(s, w, "game") ? { act: "hunt", why: need + "go hunting." } : null;
    if (m === "clay") return nearKind(s, w, "clay") ? { act: "dig", want: { item: "clay", n, total: true }, why: need + "dig clay first." } : null;
    if (m === "planks") return !E.hasTool(s, "saw") ? { act: "make", item: "saw", why: need + "make a saw first, so chopping saws planks." }
      : nearKind(s, w, "forest") ? { act: "chop", want: { item: "planks", n, total: true }, why: need + "saw planks first." } : null;
    if (m === "arrows" || m === "medicine" || m === "bricks" || m === "rope" || m === "torch" || m === "raftpart") return { act: "make", item: m, why: need + "make some first." };
    if (m === "salt") return { act: "salt", why: need + "boil seawater for salt first." };
    if (m === "meat") return nearKind(s, w, "game") ? { act: "hunt", why: need + "go hunting first." } : null;
    if (m === "fish") return nearKind(s, w, "fishing") ? { act: "fish", why: need + "catch a fish first." } : null;
    if (m === "crab") return nearKind(s, w, "crabs") ? { act: "forage", want: { item: "crab", n }, why: need + "gather crabs on the shore first." } : null;
    if (m === "dried") return (s.drying || []).some(d => s.time >= d.done) ? { act: "collect", why: need + "collect what has dried first." }
      : E.raw(s) > 0 && (s.racks || []).length ? { act: "dry", why: need + "hang raw food to dry first." } : null;
    if (m === "feathers") return nearKind(s, w, "nest") ? { act: "forage", want: { item: "feathers", n }, why: need + "look for feathers where birds nest." } : nearKind(s, w, "game") ? { act: "hunt", why: need + "hunt a bird." } : null;
    if (m === "bamboo") {
      if (tile(w, s.x, s.y) === "F") return { act: "forage", why: need + "forage in the forest first." };
      const grove = findWhere(w, s, (x, y) => tile(w, x, y) === "F" && atKind(s, w, "forage", x, y));
      return grove ? { act: "goto", x: grove[0], y: grove[1], why: "Bamboo grows in the forest, so you go looking there first.", arrive: "You arrive in the forest." } : null;
    }
    return nearKind(s, w, "forage") ? { act: "forage", why: need + "gather some first." } : null;
  };
  const costText = recipe => Object.entries(recipe).map(([m, n]) => n + " " + m).join(" and ");
  // Standing at a workbench, for bench work: walk to one he has, or gather for and build one where he stands
  // (walking to ground that will take it first). null when he is already at a bench.
  const benchStep = (c, E, what) => {
    const { s, w } = c;
    if (E.benchHere(s)) return null;
    const at = E.findWhere(w, s, (x, y) => E.atKind(s, w, "bench", x, y));
    if (at) return { act: "goto", x: at[0], y: at[1], why: what + " needs a workbench, so you go to yours first.", arrive: "You arrive at your workbench." };
    if ((s.benches || []).length >= BUILDINGS.bench.max) return null; // cannot build another; the act itself will say so
    const gather = gatherFor(c, E, BUILDINGS.bench.make, "a workbench", true);
    if (gather) return gather;
    if (!BUILDINGS.bench.ground.includes(E.tile(w, s.x, s.y))) {
      const ground = E.findWhere(w, s, (x, y) => BUILDINGS.bench.ground.includes(E.tile(w, x, y)));
      if (ground) return { act: "goto", x: ground[0], y: ground[1], why: "You need a workbench for " + what.toLowerCase() + ", so you find ground for one first.", arrive: "You arrive on good ground." };
      return null;
    }
    return { act: "bench", why: what + " needs a workbench, so you build one first." };
  };
  // What a repair order mends: the named tool or garment, a slot's garment, or (unnamed) the most worn thing he owns.
  const repairTarget = (s, item) => {
    if (TOOLS[item] || GARMENTS[item]) return item;
    if (item === "body" || item === "head") return s.worn?.[item] || null;
    const worn = [...Object.keys(TOOLS).map(k => [k, s.tools?.[k] > 0 ? s.tools[k] / TOOLS[k].uses : 1]),
      ...[...new Set([...Object.values(s.worn || {}), ...(s.gear || [])])].filter(k => GARMENTS[k]).map(k => [k, Number.isInteger(s.wear?.[k]) ? s.wear[k] / GARMENTS[k].life : 1])]
      .filter(([k]) => repairCost(s, k)).sort((a, b) => a[1] - b[1]);
    return worn[0]?.[0] || null;
  };
  // A building (expansion E): one entry per kind, driven by BUILDINGS in survival.js. prep gathers the
  // recipe first (wood, leaves, stones, hides, each gathered where it grows); run checks the tile, the
  // cap and the pack, pays, spends the ticks and puts the building on this tile. The hut is the odd one:
  // it upgrades a shelter, so its prep and checks are its own (opts).
  const building = (kind, ticks, opts = {}) => {
    const d = BUILDINGS[kind];
    return {
      ticks, base: null, needs: costText(d.make) + (kind === "hut" ? ", on a shelter" : ", built on this tile") + " (at most " + d.max + ")",
      info: (kind === "hut" ? "upgrade your shelter to a hut" : "build a " + d.name) + ": " + d.info,
      skill: "building", trains: ["building"], worky: true, labour: true,
      bill: () => ({ ...d.make }),
      prep(c, E) {
        if (opts.prep) return opts.prep(c, E);
        if (opts.here(E, c.s) || opts.count(c.s) >= d.max) return null; // refused in place, not after gathering
        return gatherFor(c, E, d.make, "a " + d.name, true);
      },
      run(c, E) {
        const { s, code, r, inv, spend } = c;
        const bad = opts.check ? opts.check(c, E) : opts.here(E, s) ? "You already have a " + d.name + " here."
          : opts.count(s) >= d.max ? "You cannot keep up more than " + d.max + " " + d.name + "s."
          : d.ground && !d.ground.includes(code) ? (code === "M" ? "The swamp is too wet to build on." : code === "W" ? "You cannot build on water." : "The ground here will not take a " + d.name + ".") : null;
        if (bad) return r(false, bad);
        if (!E.canPayBuild(inv, d.make)) return r(false, "You need " + costText(d.make) + " for a " + d.name + " (planks pay for wood, bricks for stones).");
        E.payBuild(inv, d.make);
        const notes = spend();
        opts.put(s, E);
        for (const k of kind === "storage" || kind === "garden" ? ["hammer", "shovel"] : ["hammer"]) { const note = E.useTool(s, k); if (note) notes.push(note); }
        return r(true, opts.done, notes);
      }
    };
  };
  return { gatherFor, costText, benchStep, repairTarget, building };
};
