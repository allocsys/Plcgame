// Action logic (plan.md R4.1): Clothing and buildings: wear, strip, hut, storage, stash, retrieve, firepit, hearth, lookout, climb, garden, bench.
// bill/prep/run per act; tables in engine/data/acts-build.js. c is the situation, E the engine;
// run returns c.r(ok, message, notes). D is the create() deps, H the shared helpers (acts-helpers.js).
export const buildActs = (D, H) => {
  const { BUILDINGS, TENT_EXPAND, TENT_INSULATE } = D;
  const { gatherFor, building } = H;
  return {
    wear: {
      run(c, E) {
        const { s, opts, r, spend } = c;
        const { GARMENTS, wearIt } = E;
        const g = GARMENTS[opts?.item];
        if (!g) return r(false, "You do not know what to wear.");
        if (s.worn?.[g.slot] === opts.item) return r(false, "You are already wearing the " + g.name + ".");
        if (!(s.gear || []).includes(opts.item)) return r(false, "You do not have a " + g.name + ".");
        const notes = spend();
        wearIt(s, opts.item);
        return r(true, "You put on the " + g.name + ".", notes);
      }
    },
    strip: {
      run(c, E) {
        const { s, opts, r, spend } = c;
        const { GARMENTS, SLOTS } = E;
        const key = opts?.item, slot = SLOTS.includes(key) ? key : GARMENTS[key]?.slot || "body", name = s.worn?.[slot];
        if (!name || (GARMENTS[key] && name !== key)) return r(false, "You are not wearing that.");
        const notes = spend();
        s.gear = [...new Set([...(s.gear || []), name])].slice(-8); s.worn = { ...s.worn, [slot]: null };
        return r(true, "You take off the " + GARMENTS[name].name + ".", notes);
      }
    },
    hut: building("hut", 8, {
      here: (E, s) => E.hutHere(s), count: s => (s.huts || []).length,
      done: "You upgrade your shelter to a hut: solid walls, a hide door and a proper roof.",
      prep(c, E) {
        const { s, inv, wood } = c, d = BUILDINGS.hut;
        if (E.hutHere(s) || (s.huts || []).length >= d.max) return null;
        const upgradable = (s.shelters || []).some(p => !(s.huts || []).includes(p));
        if (!upgradable) { // no shelter to upgrade: gather for both, put the shelter up, then upgrade it
          const total = E.WOOD.shelter + d.make.wood;
          return wood(total - (inv.planks || 0), "a shelter and a hut") || (E.buildHave(inv, "wood") >= total ? { act: "shelter", why: "A hut starts as a shelter, so you build one first." } : null);
        }
        return gatherFor(c, E, d.make, "a hut", true);
      },
      check(c, E) {
        const { s } = c;
        if (E.hutHere(s)) return "You already have a hut here.";
        if (!(s.shelters || []).includes(E.here(s))) return "A hut upgrades a shelter: build a shelter here first.";
        if ((s.huts || []).length >= BUILDINGS.hut.max) return "You cannot keep up more than " + BUILDINGS.hut.max + " huts.";
        return null;
      },
      put(s, E) { s.huts = [...(s.huts || []), E.here(s)].slice(-BUILDINGS.hut.max); }
    }),
    expand: {
      bill: s => { const cap = s.tentUp?.[s.x + "," + s.y]?.cap || 1; return cap < 3 ? { ...TENT_EXPAND[cap + 1] } : {}; },
      prep(c, E) {
        const { s } = c;
        if (!(s.shelters || []).includes(E.here(s))) return null;
        const cap = E.tentUpAt(s, s.x, s.y).cap;
        return cap < 3 ? gatherFor(c, E, TENT_EXPAND[cap + 1], "the tent expansion", true) : null;
      },
      run(c, E) {
        const { s, r, inv, spend } = c, at = E.here(s);
        if (!(s.shelters || []).includes(at))
          return r(false, "There is no shelter here to expand. Build one first, then add a wing.");
        const up = E.tentUpAt(s, s.x, s.y);
        if (up.cap >= 3) return r(false, "The " + (E.hutHere(s) ? "hut" : "shelter") + " already sleeps three — the whole party.");
        const cost = TENT_EXPAND[up.cap + 1];
        if (!E.canPayBuild(inv, cost))
          return r(false, "A wing for sleeper " + (up.cap + 1) + " wants " + Object.entries(cost).map(([m, n]) => n + " " + m).join(" and ") + ".");
        E.payBuild(inv, cost);
        s.tentUp = { ...(s.tentUp || {}), [at]: { cap: up.cap + 1, ins: up.ins } };
        const notes = spend(), hut = E.hutHere(s);
        return r(true, up.cap + 1 === 2
          ? "You raise a lean-to wing against the " + (hut ? "hut" : "shelter") + ": it sleeps two now, side by side under one roof."
          : "You add a second wing and lengthen the ridge: the " + (hut ? "hut" : "shelter") + " sleeps three, the whole party.", notes);
      }
    },
    insulate: {
      bill: s => { const ins = s.tentUp?.[s.x + "," + s.y]?.ins || 0; return ins < 2 ? { ...TENT_INSULATE[ins].make } : {}; },
      prep(c, E) {
        const { s } = c;
        if (!(s.shelters || []).includes(E.here(s))) return null;
        const ins = E.tentUpAt(s, s.x, s.y).ins;
        return ins < 2 ? gatherFor(c, E, TENT_INSULATE[ins].make, "the insulation", true) : null;
      },
      run(c, E) {
        const { s, r, inv, spend } = c, at = E.here(s);
        if (!(s.shelters || []).includes(at))
          return r(false, "There is no shelter here to insulate. Build one first, then line its walls.");
        const up = E.tentUpAt(s, s.x, s.y);
        if (up.ins >= 2) return r(false, "The walls are already clay-daubed and double: as warm as building gets.");
        const next = TENT_INSULATE[up.ins];
        if (!E.canPayBuild(inv, next.make))
          return r(false, "The " + next.name + " wants " + Object.entries(next.make).map(([m, n]) => n + " " + m).join(" and ") + ".");
        E.payBuild(inv, next.make);
        s.tentUp = { ...(s.tentUp || {}), [at]: { cap: up.cap, ins: up.ins + 1 } };
        const notes = spend(), hut = E.hutHere(s);
        return r(true, up.ins + 1 === 1
          ? "You line the " + (hut ? "hut" : "shelter") + " walls with leaves and hide panels and hang a door flap: the wind finds far fewer gaps."
          : "You daub the walls with clay over a second skin of leaves: thick, still air inside, and the cold mostly stays out.", notes);
      }
    },
    storage: building("storage", 6, {
      here: (E, s) => !!E.storeAt(s, s.x, s.y), count: s => (s.stores || []).length,
      done: "You dig a storage pit and line it with wood and stones.",
      put(s) { s.stores = [...(s.stores || []), { x: s.x, y: s.y, food: {} }]; }
    }),
    stash: {
      prep(c, E) {
        const { s, inv } = c;
        if ((s.stores || []).length || !E.FOOD.some(k => inv[k] > 0)) return null;
        return gatherFor(c, E, BUILDINGS.storage.make, "a storage pit") || { act: "storage", why: "You need a storage pit first, so you dig one." };
      },
      run(c, E) {
        const { s, r, inv, spend } = c, { FOOD, STORE_CAP, storeAt } = E, pit = storeAt(s, s.x, s.y);
        if (!pit) return r(false, "There is no storage pit here.");
        const notes = spend();
        let room = STORE_CAP - E.storedCount(pit);
        if (room <= 0) return r(false, "The storage pit is full.", notes);
        // Oldest batches first, across kinds, so what would turn soonest is what gets the pit's slow ageing.
        const batches = FOOD.flatMap(k => {
          const list = (s.batches?.[k] || []).map(b => ({ k, b })), batched = list.reduce((n, e) => n + e.b[0], 0);
          if (inv[k] > batched) list.push({ k, b: [inv[k] - batched, s.time], loose: true }); // unbached food counts as fresh
          return list;
        }).sort((a, b) => a.b[1] - b.b[1]);
        const moved = [];
        for (const { k, b } of batches) {
          if (room <= 0) break;
          const n = Math.min(room, b[0], inv[k]);
          if (n <= 0) continue;
          b[0] -= n; inv[k] -= n; room -= n;
          const list = pit.food[k] = pit.food[k] || [], same = list.find(x => x[1] === b[1] && x[2] === s.time);
          if (same) same[0] += n; else list.push([n, b[1], s.time]);
          list.sort((a, b2) => a[1] - b2[1]);
          moved.push(n + " " + k);
        }
        for (const k of FOOD) if (s.batches?.[k]) s.batches[k] = s.batches[k].filter(b => b[0] > 0);
        if (!moved.length) return r(false, "You have no food to store.", notes);
        return r(true, "You stash " + moved.join(" and ") + " in the storage pit (" + E.storedCount(pit) + "/" + STORE_CAP + ").", notes);
      }
    },
    retrieve: {
      run(c, E) {
        const { s, r, inv, spend } = c, { STORE_RATE, stock, storeAt } = E, pit = storeAt(s, s.x, s.y);
        if (!pit) return r(false, "There is no storage pit here.");
        if (!E.storedCount(pit)) return r(false, "The storage pit is empty.");
        const notes = spend(), got = [];
        for (const k of Object.keys(pit.food)) {
          const list = pit.food[k].sort((a, b) => a[1] - b[1]);
          while (list.length && inv[k] < 99) {
            const [n, stamp, at] = list[0], take = Math.min(n, 99 - inv[k]);
            // Half the pit time never counted against the food: credit it to the batch's stamp.
            stock(s, k, take, Math.min(s.time, stamp + Math.floor((s.time - at) * (1 - STORE_RATE))));
            list[0][0] -= take; if (!list[0][0]) list.shift();
            got.push(take + " " + k);
          }
          if (!list.length) delete pit.food[k];
        }
        if (!got.length) return r(false, "Your pack is full.", notes);
        return r(true, "You take " + got.join(" and ") + " from the storage pit.", notes);
      }
    },
    firepit: building("firepit", 4, {
      here: (E, s) => E.firepitAt(s, s.x, s.y), count: s => (s.firepits || []).length,
      done: "You ring a stone firepit, deep and sheltered from the wind.",
      put(s) { s.firepits = [...(s.firepits || []), [s.x, s.y]]; }
    }),
    hearth: {
      bill: (s, st, away, q) => { const lv = q.fireLevelAt ? q.fireLevelAt(s, s.x, s.y) : 0; return lv >= 1 && lv < 3 ? { ...q.FIRE_LEVELS[lv + 1].make } : {}; },
      run(c, E) {
        const { s, r, inv, spend } = c, lv = E.fireLevelAt(s, s.x, s.y);
        if (!lv) return r(false, "There is no firepit here to upgrade. Ring one first (4 stones).");
        if (lv >= 3) return r(false, "The stone fireplace is as good as fire gets.");
        const next = E.FIRE_LEVELS[lv + 1];
        if (!E.canPayBuild(inv, next.make)) return r(false, "A " + next.name + " wants " + Object.entries(next.make).map(([m, n]) => n + " " + m).join(" and ") + ".");
        E.payBuild(inv, next.make);
        s.firepits = s.firepits.map(p => p[0] === s.x && p[1] === s.y ? [p[0], p[1], lv + 1] : p);
        const notes = spend();
        return r(true, lv + 1 === 2 ? "You line the pit with clay and brick it round: a clay hearth. Fires here burn longer and the rain barely reaches them."
          : "You raise stone walls and a chimney over the hearth: a stone fireplace. Wind and rain cannot touch a fire in it now.", notes);
      }
    },
    lookout: building("lookout", 8, {
      here: (E, s) => E.lookoutAt(s, s.x, s.y), count: s => (s.lookouts || []).length,
      done: "You raise a lookout platform on lashed poles.",
      put(s) { s.lookouts = [...(s.lookouts || []), [s.x, s.y]]; }
    }),
    climb: {
      run(c, E) {
        const { s, world, r, spend } = c;
        if (!E.lookoutAt(s, s.x, s.y)) return r(false, "There is no lookout platform here.");
        const notes = spend(), scan = E.scanLookout(s, world);
        if (scan.found.length) notes.push(...E.moodGrant(s, "inspired"));
        const bits = [];
        if (scan.found.length) bits.push("you spot " + scan.found.map(k => E.SITES[k].title).join(" and "));
        if (scan.sign.length) bits.push("sign nearby: " + scan.sign.join(", "));
        return r(true, "You climb the lookout and look around" + (bits.length ? ": " + bits.join("; ") + "." : ".") + " " + E.forecast(s).text + " " + E.shipHint(s).text, notes);
      }
    },
    garden: building("garden", 5, {
      here: (E, s) => !!E.gardenAt(s, s.x, s.y), count: s => (s.gardens || []).length,
      done: "You clear a garden plot and fence it with sticks and leaves.",
      put(s) { s.gardens = [...(s.gardens || []), { x: s.x, y: s.y, planted: null, done: null }]; }
    }),
    bench: building("bench", 5, {
      here: (E, s) => E.benchAt(s, s.x, s.y), count: s => (s.benches || []).length,
      done: "You build a workbench: a flat top on stout legs, with room to work.",
      put(s) { s.benches = [...(s.benches || []), [s.x, s.y]]; }
    }),
  };
};
