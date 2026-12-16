// Action logic (plan.md R4.1): Rescue: signal, respects, flash.
// bill/prep/run per act; tables in engine/data/acts-rescue.js. c is the situation, E the engine;
// run returns c.r(ok, message, notes). D is the create() deps, H the shared helpers (acts-helpers.js).
import { aliveActors } from "../actors/actor.js";
import { recordParty } from "../actors/party-log.js";
import { RESCUE, openRescue } from "../actors/rescue.js";

// A seen signal: count it, remember it, and on the third either rescue a
// lone hero at once (unchanged) or open the boat window for a party (C6).
function seenSignal(c, E, via, word) {
  const { s, r, notes, rng } = c;
  s.signalDays = [...s.signalDays, E.dayNum(s.time)].slice(-E.ESCAPE_SIGNALS);
  recordParty(s, "signal", null, "A ship saw the " + word + " (" + s.signalDays.length + "/" + E.ESCAPE_SIGNALS + ").");
  if (s.signalDays.length < E.ESCAPE_SIGNALS)
    return r(true, via === "flash"
      ? "Far out, the sail dips in answer to your flash (" + s.signalDays.length + "/" + E.ESCAPE_SIGNALS + ")."
      : "A ship dips its flag at your smoke (" + s.signalDays.length + "/" + E.ESCAPE_SIGNALS + ").", notes);
  const boat = openRescue(s, via, s.x, s.y, rng);
  if (!boat) { s.escaped = s.over = true; s.cause = "rescued";
    return r(true, via === "flash" ? "The third ship to catch your flash turns for shore. You are rescued!"
      : "The third ship to see your smoke turns for shore. You are rescued!", notes); }
  return r(true, "The third ship turns for shore and lowers a boat — room for " + boat.room
    + " of " + aliveActors(s).length + ", and it will wait about " + RESCUE.waitTicks
    + " hours at the signal point. Gather everyone here and choose who boards.", notes);
}
export const rescueActs = (D, H) => {
  const { WOOD } = D;
  return {
    signal: {
      bill: (s, st, away, q) => ({ wood: WOOD.signal }),
      prep(c, E) {
        const { s, wood } = c;
        const { WOOD, dayNum } = E;
        return s.signalDays.includes(dayNum(s.time)) || E.raining(s) ? null : wood(WOOD.signal, "a signal fire");
      },
      run(c, E) {
        const { s, code, r, inv, spend } = c;
        const { ESCAPE_SIGNALS, SIGNAL_TICKS, WOOD, dayNum, moodGrant } = E;
        // Rain and an already-lit signal refuse wherever he stands (prep does not walk him to the rocks then), so they come before the tile.
        if (E.raining(s)) return r(false, "The rain drowns the signal before it can smoke.");
        if (s.signalDays.includes(dayNum(s.time))) return r(false, "You already lit a signal today.");
        if (code !== "R") return r(false, "A signal fire needs high ground: go to the rocks.");
        if (inv.wood < WOOD.signal) return r(false, "You need " + WOOD.signal + " wood.");
        inv.wood -= WOOD.signal;
        const seen = E.shipToday(s), day = dayNum(s.time), notes = spend();
        s.fires = [...(s.fires || []), { x: s.x, y: s.y, until: s.time + SIGNAL_TICKS, signal: true }].slice(-6); // signal: additive, so the painter can raise its tall smoke column; an old save's fires are plain campfires
        notes.push(...moodGrant(s, "hopeful")); // lighting a signal is hope, seen or not; a seen one also lifts the mood target (mood.js)
        if (!seen) return r(true, "Your signal fire burns, but no ship passes to see it.", notes);
        void day;
        return seenSignal({ ...c, notes }, E, "signal", "signal fire");
      }
    },
    respects: {
      run(c, E) {
        const { s, r, spend } = c;
        const camp = E.foundCamps(s).find(k => k.x === s.x && k.y === s.y);
        if (!camp) return r(false, "There is no grave here. Find an old camp first; its cairn is the grave.");
        const day = E.dayNum(s.time);
        if (camp.respectsDay === day) return r(false, "You have already paid your respects at " + camp.who + "'s grave today. The lesson keeps until tomorrow.");
        camp.respectsDay = day;
        const notes = spend(), skill = camp.skill || "foraging";
        s.xp = { ...s.xp, [skill]: Math.min(1000, (s.xp?.[skill] || 0) + 5) }; // a small lesson, bounded by the day and the grave
        notes.push(...E.moodGrant(s, "remembered"), ...E.moodGrant(s, "inspired"));
        return r(true, "You kneel at " + camp.who + "'s cairn and read the carving: \"" + camp.who + " — " + camp.days + " day" + (camp.days > 1 ? "s" : "") + ", " + camp.cause + ".\" Their " + skill + " lesson settles in (+5 " + skill + " xp).", notes);
      }
    },
    flash: {
      run(c, E) {
        const { s, code, r, inv, rng, spend } = c;
        const { ESCAPE_SIGNALS, dayNum, moodGrant } = E;
        if (!inv.mirror) return r(false, "You have no signal mirror. Polish a shell with stones at a workbench.");
        if (s.signalDays.includes(dayNum(s.time))) return r(false, "A ship has already seen your signal today.");
        if (s.mirrorDay === dayNum(s.time)) return r(false, "You have already flashed the mirror today; the sun will not wait for a second try.");
        if (!E.mirrorSky(s)) return r(false, "No sun to flash: the mirror needs clear daylight (calm, clear or heat, and not night).");
        if (code !== "R" && !E.lookoutHere(s)) return r(false, "A mirror flash needs high ground: go to the rocks, or climb a lookout.");
        s.mirrorDay = dayNum(s.time);
        const notes = spend();
        notes.push(...moodGrant(s, "hopeful")); // flashing at the horizon is hope, seen or not
        if (!E.shipToday(s)) return r(true, "You flash the mirror at an empty horizon. No ship passes to see it. (" + E.shipHint(s).text + ")", notes);
        if (rng() >= E.mirrorOdds(s)) return r(true, "You flash the mirror at the passing sail, again and again. It does not turn. Perhaps tomorrow, or smoke would carry further.", notes);
        return seenSignal({ ...c, notes }, E, "flash", "mirror flash");
      }
    },
  };
};
