// Action logic (plan.md R4.1): Stores and traps: bed, rack, dry, collect, set, check.
// bill/prep/run per act; tables in engine/data/acts-stores.js. c is the situation, E the engine;
// run returns c.r(ok, message, notes). D is the create() deps, H the shared helpers (acts-helpers.js).
export const storesActs = (D, H) => {
  const { WOOD, BED, TRAPS } = D;
  const { gatherFor, costText } = H;
  return {
    bed: {
      bill: (s, st, away, q) => ({ leaves: BED.leaves }),
      prep(c, E) {
        const { s, w, inv } = c;
        const { BED, nearKind } = E;
        return inv.leaves < BED.leaves && nearKind(s, w, "forage") ? { act: "forage", why: "You need " + BED.leaves + " leaves for a bed, so you gather some first." } : null;
      },
      run(c, E) {
        const { s, world, code, r, inv, spend } = c;
        const { BED, bedHere, caveHere, here, sheltered } = E;
        if (bedHere(s)) return r(false, "You already have a bed here.");
        if (code === "R" && !caveHere(s, world)) return r(false, "The rocks are too hard to make a bed on.");
        if (code === "M") return r(false, "The swamp is too wet for a bed.");
        if (code === "W") return r(false, "You cannot make a bed on water.");
        if (inv.leaves < BED.leaves) return r(false, "You need " + BED.leaves + " leaves.");
        inv.leaves -= BED.leaves;
        const notes = spend();
        s.beds = [...(s.beds || []), here(s)].slice(-6);
        return r(true, caveHere(s, world) ? "You lay a bed of leaves in the cave." : sheltered(s) ? "You lay a bed of leaves inside your shelter." : "You make a bed of leaves.", notes);
      }
    },
    rack: {
      bill: (s, st, away, q) => ({ wood: WOOD.rack }),
      prep(c, E) {
        const { s, wood } = c;
        const { MAX_RACKS, WOOD, rackAt } = E;
        return rackAt(s, s.x, s.y) || (s.racks || []).length >= MAX_RACKS ? null : wood(WOOD.rack, "a drying rack");
      },
      run(c, E) {
        const { s, code, r, inv, spend } = c;
        const { MAX_RACKS, WOOD, rackAt } = E;
        if (rackAt(s, s.x, s.y)) return r(false, "You already have a drying rack here.");
        if ((s.racks || []).length >= MAX_RACKS) return r(false, "You cannot keep up more than " + MAX_RACKS + " racks.");
        if (code === "R") return r(false, "The rocks are too hard to build on.");
        if (code === "M") return r(false, "The swamp is too wet to build on.");
        if (code === "W") return r(false, "You cannot build a rack on water.");
        if (!E.canPayBuild(inv, { wood: WOOD.rack })) return r(false, "You need " + WOOD.rack + " wood.");
        E.payBuild(inv, { wood: WOOD.rack });
        const notes = spend(), note = E.useTool(s, "hammer"); if (note) notes.push(note);
        s.racks = [...(s.racks || []), [s.x, s.y]].slice(-MAX_RACKS);
        return r(true, "You build a drying rack.", notes);
      }
    },
    dry: {
      bill: (s, st, away, q) => q.smoking(s) ? { wood: WOOD.stoke } : {},
      prep(c, E) {
        const { s, w, inv, wood } = c;
        const { WOOD, nearKind, raw } = E;
        if (!raw(s) || nearKind(s, w, "rack")) return null;
        return wood(WOOD.rack, "a drying rack") || (inv.wood >= WOOD.rack ? { act: "rack", why: "You need a rack to dry food on, so you build one first." } : null);
      },
      run(c, E) {
        const { s, r, inv, spend } = c;
        const { DRY_TICKS, RAW, rackAt, raw, unstock } = E;
        if (!rackAt(s, s.x, s.y)) return r(false, "There is no drying rack here.");
        if (!raw(s)) return r(false, "You have nothing raw to dry.");
        if ((s.drying || []).filter(d => d.x === s.x && d.y === s.y).length >= 4) return r(false, "The rack is full.");
        const notes = spend(), hung = [];
        for (const k of RAW) { const n = unstock(s, k, inv[k]); if (n) { s.drying = [...(s.drying || []), { x: s.x, y: s.y, kind: k, n, done: s.time + DRY_TICKS }]; hung.push(n + " " + k); } }
        if (!hung.length) return r(false, "The raw food has rotted before you could hang it.", notes);
        return r(true, "You hang " + hung.join(" and ") + " on the rack to dry.", notes);
      }
    },
    collect: {
      prep(c, E) {
        const { s } = c;
        const ready = (s.drying || []).find(d => s.time >= d.done && !(d.x === s.x && d.y === s.y));
        return ready ? { act: "goto", x: ready.x, y: ready.y, why: "The dried food is ready, so you go to collect it." } : null;
      },
      run(c, E) {
        const { s, r, spend } = c;
        const { rackAt, stock } = E;
        if (!rackAt(s, s.x, s.y)) return r(false, "There is no drying rack here.");
        const here = (s.drying || []).filter(d => d.x === s.x && d.y === s.y), ready = here.filter(d => s.time >= d.done);
        if (!here.length) return r(false, "There is nothing on the rack.");
        if (!ready.length) return r(false, "Nothing on the rack is ready yet.");
        const notes = spend();
        s.drying = s.drying.filter(d => !ready.includes(d));
        let n = 0;
        for (const d of ready) { stock(s, "dried", d.n); n += d.n; }
        return r(true, "You collect " + n + " portion" + (n > 1 ? "s" : "") + " of dried food.", notes);
      }
    },
    set: {
      bill: (s, st) => TRAPS[st.item]?.make || { wood: 3, leaves: 3 }, // unnamed: gather for the dearer one
      prep(c, E) {
        const { s, w, step } = c;
        const { MAX_TRAPS, TRAPS, atKind } = E;
        if ((s.traps || []).length >= MAX_TRAPS) return null; // the act itself says why not, in place
        // Unnamed, gather for whichever trap this tile suits (a snare, if he will walk to one).
        const kind = TRAPS[step.item] ? step.item : atKind(s, w, "fishtrap", s.x, s.y) && !atKind(s, w, "snare", s.x, s.y) ? "fishtrap" : "snare";
        return gatherFor(c, E, TRAPS[kind].make, "a " + TRAPS[kind].name);
      },
      run(c, E) {
        const { s, opts, r, code, water, inv, spend } = c;
        const { MAX_TRAPS, TRAPS, spent, trapAt } = E;
        const kind = TRAPS[opts?.item] ? opts.item : water && code !== "F" && code !== "G" ? "fishtrap" : "snare", d = TRAPS[kind];
        if ((s.traps || []).length >= MAX_TRAPS) return r(false, "You cannot keep up more than " + MAX_TRAPS + " traps.");
        if (trapAt(s, s.x, s.y)) return r(false, "You already have a trap here.");
        if (kind === "snare" && code !== "F" && code !== "G") return r(false, "A snare needs forest or grass.");
        if (kind === "fishtrap" && !water) return r(false, "A fish trap needs water next to it.");
        if (spent(s, d.stock, s.x, s.y)) return r(false, kind === "snare" ? "The game has moved off from here; a snare would catch nothing." : "This stretch is fished out; a fish trap would catch nothing.");
        if (Object.entries(d.make).some(([m, n]) => inv[m] < n)) return r(false, "You need " + costText(d.make) + " for a " + d.name + ".");
        for (const [m, n] of Object.entries(d.make)) inv[m] -= n;
        const notes = spend();
        s.traps = [...(s.traps || []), { x: s.x, y: s.y, kind, set: s.time, checked: s.time, uses: d.uses }];
        const out = r(true, "You set a " + d.name + ". Check it in a few hours; a day is best, longer risks the catch being robbed.", notes);
        out.item = kind; // playback draws the right trap
        return out;
      }
    },
    check: {
      prep(c, E) {
        const { s } = c;
        // The trap that has sat longest is the one worth the walk, as with dried food ready on a rack.
        const due = [...(s.traps || [])].sort((a, b) => a.set - b.set)[0], here = E.trapAt(s, s.x, s.y);
        if (here && s.time - here.set >= 12) return null; // a due trap underfoot is checked, not an older one across the island
        return due && !(due.x === s.x && due.y === s.y) && s.time - due.set >= 12 ? { act: "goto", x: due.x, y: due.y, why: "Your " + E.TRAPS[due.kind].name + " has been set a while, so you go to check it." } : null;
      },
      run(c, E) {
        const { s, world, r, spend } = c;
        const { TRAPS, stock, take, trapAt, trapOutcome } = E, trap = trapAt(s, s.x, s.y);
        if (!trap) return r(false, "There is no trap here.");
        const d = TRAPS[trap.kind], at = s.time;
        if (at - trap.set < 2) return r(false, "You only just set the " + d.name + ". Give it a few hours.");
        const out = trapOutcome(s, world, trap, at), notes = spend();
        trap.checked = at; trap.uses--;
        let ok = false, msg;
        if (out.kind === "caught") {
          take(s, out.stock, trap.x, trap.y); // the catch comes out of the tile, like a hunt or a catch by hand
          stock(s, out.food, 1, out.catchAt); // stamped when it was caught, so it has aged in the trap
          for (const [k, n] of Object.entries(out.extra || {})) stock(s, k, n);
          ok = true;
          msg = "Your " + d.name + " has caught " + (out.food === "fish" ? "a fish" : out.food === "crab" ? "a crab" : out.prey === "bird" ? "a bird, and you keep the feathers" : out.prey === "snake" ? "a snake, safely dead in the loop" : "small game") + "." + (at - out.catchAt >= 24 ? " It has been there a while and smells it." : "");
        } else if (out.kind === "robbed") {
          take(s, out.stock, trap.x, trap.y);
          msg = "Something got to your " + d.name + " first: " + (out.food === "fish" || out.food === "crab" ? "scales and a torn net" : "fur, blood and a sprung loop") + ", and the catch is gone.";
        } else msg = "Your " + d.name + " is empty.";
        if (trap.uses <= 0) { s.traps = s.traps.filter(t => t !== trap); notes.push("The " + d.name + " breaks apart as you handle it."); }
        else { trap.set = s.time; msg += " You reset it."; }
        return r(ok, msg, notes);
      }
    },
  };
};
