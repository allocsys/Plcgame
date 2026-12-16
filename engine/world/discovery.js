// Discovery: walking next to a site or an old camp finds it, with its loot,
// journal and lesson. Events go through `events` so they play back and log.
import Mood from "../character/mood.js";
import { milestoneNotes } from "../character/omens.js";
import { listOf } from "../core/util.js";
import { weatherOf } from "../core/weather.js";
import { lookoutHere } from "../items/buildings.js";
import { GARMENTS, cleanWear } from "../items/clothing.js";
import { stock } from "../items/spoilage.js";
import { TOOLS, emptyTools, toolUses } from "../items/tools.js";
import { cleanLoot } from "../save/legacy.js";
import { seenSite, siteState } from "./kinds.js";
import Sites from "./sites.js";

// Walking next to an unfound camp finds it: you read the journal and take what is left. Events go through `events` so they play back and log.
export function discover(s, events, world) {
  // A site is found by walking next to it, like a camp: seen from then on, shown on the map, and
  // its lead goes into the story memory (story.js), with no AI call of its own.
  const reach = weatherOf(s) === "fog" ? 0 : lookoutHere(s) ? 2 : 1; // in fog a place is only found by standing on it; a lookout spots it further off
  if (world) for (const p of Sites.sites(world)) {
    if (seenSite(s, p.kind) || Math.abs(p.x - s.x) + Math.abs(p.y - s.y) > reach) continue;
    s.sites = { ...Sites.cleanSites(s.sites), [p.kind]: { ...siteState(s, p.kind), seen: true } };
    events.push({ act: "find", ok: true, site: p.kind, msg: Sites.SITES[p.kind].found, notes: [...Mood.grant(s, "inspired"), ...milestoneNotes(s, ["site"])], gains: [] });
  }
  for (const c of s.camps || []) {
    if (c.found || Math.abs(c.x - s.x) + Math.abs(c.y - s.y) > reach) continue;
    // A party member's fresh grave is not a ruin to loot in the tick they
    // died (#187); later the party recovers the pack, worded as their grave.
    if (c.party && s.time <= c.died) continue;
    const got = [], inv = c.loot.inv;
    for (const [k, n] of Object.entries(inv)) { const had = s.inv[k]; stock(s, k, n); if (s.inv[k] > had) got.push((s.inv[k] - had) + " " + k); }
    const gear = c.loot.gear.filter(g => !(s.gear || []).includes(g) && s.worn?.[GARMENTS[g].slot] !== g);
    s.gear = [...new Set([...(s.gear || []), ...gear])].slice(0, 8);
    s.wear = { ...s.wear, ...cleanWear(c.loot.wear, gear) }; // clothes keep the wear they were left with
    for (const g of gear) got.push("a " + GARMENTS[g].name);
    for (const k of Object.keys(TOOLS)) { // a tool with uses left, taken when it beats the one in hand (or the broken one)
      const left = c.loot.tools?.[k];
      if (left > 0 && left > (toolUses(s, k) || 0)) { s.tools = { ...emptyTools(), ...s.tools, [k]: left }; delete s.spear; got.push("a " + TOOLS[k].name); }
    }
    const cause = /^(died|starved|froze|bled)/.test(c.cause) ? c.cause : "died";
    c.found = true; c.loot = cleanLoot(null);
    const lost = c.spoiled; c.spoiled = 0;
    if (c.party) {
      events.push({ act: "find", ok: true, camp: { who: c.who, days: c.days, cause }, notes: [],
        msg: "You come to " + c.who + "'s grave. " + (got.length ? "You take " + listOf(got) + " from their pack." : "Nothing useful is left in their pack.") + (lost ? " The food has long since rotted." : "")
          + " Pay respects here and their " + (c.skill || "foraging") + " lesson is yours for the day.", gains: [] });
      continue;
    }
    const inspired = Mood.grant(s, "inspired");
    events.push({ act: "find", ok: true, camp: { who: c.who, days: c.days, cause }, notes: inspired, msg: "You find the ruins of an old camp. " + c.who + " " + cause + " here after " + c.days + " day" + (c.days > 1 ? "s" : "") + ". A cairn marks the grave, its cross carved: \"" + c.who + " — " + c.days + " day" + (c.days > 1 ? "s" : "") + ", " + cause + ".\" Pay respects here and their " + (c.skill || "foraging") + " lesson is yours for the day.", gains: [] });
    for (const l of c.journal) events.push({ act: "journal", ok: true, msg: "Journal: " + l, notes: [], gains: [] });
    events.push({ act: "find", ok: true, msg: (got.length ? "You take " + listOf(got) + " from what is left." : "Nothing useful is left.") + (lost ? " The food has long since rotted." : ""), notes: [], gains: [] });
  }
}
