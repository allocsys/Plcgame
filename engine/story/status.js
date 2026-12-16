// Text for the prompt and the UI: the status line and the short map legend.
import { dogLabel, dogOf, dogPresent, dogWith } from "../actors/dog.js";
import { predatorRisk, predatorsKnown } from "../actors/predators.js";
import Ch from "../character/character.js";
import Cd from "../character/conditions.js";
import Dreams from "../character/dreams.js";
import { level } from "../character/health.js";
import Mood from "../character/mood.js";
import { DAY_LEN, SEASON_LEN, dayNum, isNight, seasonDay, seasonOf } from "../core/clock.js";
import { LOW } from "../core/needs.js";
import { forecast, weatherOf, windfall, wx } from "../core/weather.js";
import { FIRE_LEVELS, STORE_CAP, benchHere, fireLevelAt, gardenRipe, hutHere, lookoutHere, storedCount, tentCapAt, tentInsAt } from "../items/buildings.js";
import { GARMENTS, SLOTS, bedHere, overheating, stiff, wearFactor, wetLabel } from "../items/clothing.js";
import { torchLit } from "../items/fire.js";
import { PERISH } from "../items/food.js";
import { RAFT_PARTS, raftCapacity, raftOdds, raftSize } from "../items/raft.js";
import { goingOff } from "../items/spoilage.js";
import { TOOLS, toolKnown, toolUses } from "../items/tools.js";
import { TRAPS } from "../items/traps.js";
import { carried, waterCap } from "../items/water.js";
import { foundCamps } from "../save/legacy.js";
import { ANIMALS, animalAt, animals, shoalNear } from "../world/animals.js";
import { caveHere, fireNear, hutCover, shelterFull, sheltered } from "../world/camp.js";
import { STOCKS, spent } from "../world/depletion.js";
import { TERRAIN, neighbours, size, tile } from "../world/gen.js";
import { seenSite, siteState } from "../world/kinds.js";
import { ESCAPE_SIGNALS, shipHint } from "../world/ship.js";
import Sites from "../world/sites.js";

// ---- Text for the prompt and the UI ----
export const needLabel = v => v >= 80 ? "fine" : v >= 50 ? "okay" : v >= LOW ? "low" : "critical";

const levelLabel = n => ["none", "mild", "bad", "severe"][level(n)];

const invText = inv => Object.entries(inv).filter(([, n]) => n > 0).map(([k, n]) => n + " " + k).join(", ") || "nothing";

export function statusText(s, world) {
  const code = tile(world, s.x, s.y), around = neighbours(world, s.x, s.y).map(([x, y]) => TERRAIN[tile(world, x, y)].name);
  return "DAY " + dayNum(s.time) + " (" + seasonOf(s) + ", day " + seasonDay(dayNum(s.time)) + " of " + SEASON_LEN + (isNight(s.time) ? ", night" : ", day") + "), weather: " + wx(s).name + ". Sky signs: " + forecast(s).text + " POSITION " + s.x + "," + s.y + " on " + TERRAIN[code].name + ", next to " + [...new Set(around)].join(", ") + ". "
    + "HP " + s.hp + "/" + s.max + ". hunger " + needLabel(s.hunger) + ", thirst " + needLabel(s.thirst) + ", warmth " + needLabel(s.warmth) + ", energy " + needLabel(s.energy)
    + ". injury " + levelLabel(s.injury) + ", illness " + (Cd.illnessLabel(s) ? Cd.illnessLabel(s) + " (" + levelLabel(s.illness) + (s.sick?.cause && s.sick.cause !== "unknown" ? ", from " + s.sick.cause : "") + "; " + Cd.illnessStage(s).hint + ")" : "none") + ". Mood " + Mood.band(s).kind + " (" + Math.round(Mood.moodOf(s)) + ")"
    + (Mood.report(s).length ? ", effects: " + Mood.report(s).map(r => r.label + " (" + r.left + " ticks left)").join(", ") : "") + ". PACK: " + invText(s.inv) + ". "
    + "Wearing: " + (SLOTS.map(k => GARMENTS[s.worn?.[k]] ? GARMENTS[s.worn[k]].name + (wearFactor(s, s.worn[k]) < 1 ? " (worn thin)" : "") : null).filter(Boolean).join(", ") || "nothing") + (s.gear?.length ? " (also carrying: " + s.gear.map(g => GARMENTS[g].name).join(", ") + ")" : "") + ", " + wetLabel(s.wet) + (Cd.labels(s).length ? ", " + Cd.labels(s).join(", ") : "") + (stiff(s) ? ", stiff from the ground" : "") + (overheating(s) ? ", overheating" : "") + ". "
    + (Object.keys(TOOLS).some(k => toolKnown(s, k)) ? "Tools: " + Object.keys(TOOLS).filter(k => toolKnown(s, k)).map(k => TOOLS[k].name + (toolUses(s, k) === 0 ? " (broken)" : " (" + toolUses(s, k) + " uses left)")).join(", ") + ". " : "")
    + (bedHere(s) ? (caveHere(s, world) ? "A bed of leaves is laid in the cave. " : sheltered(s) ? "A bed of leaves is laid in your shelter here. " : "A bed of leaves is here. ") : "")
    + (Sites.siteAt(world, s.x, s.y) ? "You are at " + Sites.SITES[Sites.siteAt(world, s.x, s.y).kind].title + ". " : "")
    + (Sites.KINDS.some(k => seenSite(s, k)) ? "Places found (goto wreck|cave|spring, search to look through one): " + Sites.KINDS.filter(k => seenSite(s, k)).map(k => { const p = Sites.siteOf(world, k); return Sites.SITES[k].name + " at " + p.x + "," + p.y + (k === "wreck" && siteState(s, k).looted ? " (searched)" : ""); }).join("; ") + ". " : "")
    + (weatherOf(s) === "fog" ? "Fog hides tracks and shoals. " : (animalAt(world, s.x, s.y) ? "Sign here: " + ANIMALS[animalAt(world, s.x, s.y)].sign + ". " : "") + (shoalNear(world, s.x, s.y) && animalAt(world, s.x, s.y) !== "fish" ? "Fish shoal in the water here. " : ""))
    + (windfall(s) ? "Fallen branches litter the ground after the storm. " : "")
    + (foundCamps(s).length ? "Old camps found (goto remains; respects at a grave once a day teaches its lesson): " + foundCamps(s).map(c => c.who + "'s grave at " + c.x + "," + c.y + " (lasted " + c.days + " days, " + c.cause + ")").join("; ") + ". " : "") + (Object.keys(STOCKS).some(a => spent(s, a, s.x, s.y)) ? "This spot is running out (" + Object.keys(STOCKS).filter(a => spent(s, a, s.x, s.y)).join(", ") + "). " : "") + (shipHint(s).text + " ") + (fireNear(s) ? "A fire burns here. " : "") + (caveHere(s, world) ? "The cave shelters you here. " : shelterFull(s) ? "The " + (hutHere(s) ? "hut" : "shelter") + " here sleeps " + tentCapAt(s, s.x, s.y) + " and is full; expand the tent so the whole party fits. " : hutCover(s) || sheltered(s) ? "You are in your " + (hutCover(s) ? "hut" : "shelter") + " (sleeps " + tentCapAt(s, s.x, s.y) + (tentInsAt(s, s.x, s.y) ? ", insulation " + tentInsAt(s, s.x, s.y) : "") + "). " : "")
    + (waterCap(s) ? "Carried water: " + carried(s).clean + " clean, " + carried(s).dirty + " dirty" + (carried(s).dirty ? " (unboiled)" : "") + " of " + waterCap(s) + " drinks. " : "")
    + ((s.racks || []).length ? "Drying racks at " + s.racks.map(([x, y]) => x + "," + y).join("; ") + ". " : "")
    + ((s.traps || []).length ? "Traps set (check to collect): " + s.traps.map(t => TRAPS[t.kind].name + " at " + t.x + "," + t.y + " (set " + (s.time - t.set) + " ticks ago, " + t.uses + " uses left)").join("; ") + ". " : "")
    + ((s.drying || []).length ? "On the rack: " + s.drying.map(d => d.n + " " + d.kind + (s.time >= d.done ? " (dried, ready to collect)" : " (drying)")).join(", ") + ". " : "")
    + (PERISH.some(k => goingOff(s, k)) ? "Some food in the pack is going off. " : "")
    + (predatorsKnown(s) && predatorRisk(s, world) >= 0.01 && s.time % DAY_LEN >= 12 ? "Predators hunt after dark and no fire burns near you; a fire keeps them away. " : "")
    + ((s.huts || []).length ? "Huts at " + s.huts.join("; ") + " (goto hut). " : "")
    + ((s.stores || []).length ? "Storage pits (stash/retrieve): " + s.stores.map(t => t.x + "," + t.y + " holding " + storedCount(t) + "/" + STORE_CAP + (storedCount(t) ? " (" + Object.entries(t.food).map(([k, list]) => list.reduce((n, b) => n + b[0], 0) + " " + k).join(", ") + ")" : "")).join("; ") + ". " : "")
    + ((s.firepits || []).length ? "Fireplaces: " + s.firepits.map(p => FIRE_LEVELS[fireLevelAt(s, p[0], p[1])].name + " at " + p[0] + "," + p[1]).join("; ") + ". " : "")
    + ((s.lookouts || []).length ? "Lookout platforms at " + s.lookouts.map(([x, y]) => x + "," + y).join("; ") + (lookoutHere(s) ? " (you are on one: climb to look around)" : "") + ". " : "")
    + ((s.gardens || []).length ? "Garden plots: " + s.gardens.map(t => t.x + "," + t.y + (t.planted == null ? " (empty, plant berries)" : gardenRipe(s, t) ? " (ripe, harvest)" : " (growing)")).join("; ") + ". " : "")
    + ((s.benches || []).length ? "Workbenches at " + s.benches.map(([x, y]) => x + "," + y).join("; ") + (benchHere(s) ? " (you stand at one: advanced tools and arrows can be made and mended)" : " (goto bench; advanced tools and arrows are made there)") + ". " : "")
    + (lookoutHere(s) && weatherOf(s) !== "fog" ? (() => { const near = [...new Set(animals(world).filter(a => Math.abs(a.x - s.x) + Math.abs(a.y - s.y) <= 2).map(a => ANIMALS[a.kind].sign))]; return near.length ? "From the lookout: " + near.join(", ") + " nearby. " : ""; })() : "")
    + (torchLit(s) ? "A lit torch burns in your hand (" + (s.torchUntil - s.time) + " ticks left). " : "")
    + (s.raft ? "Your raft waits at " + s.raft.x + "," + s.raft.y + " (hull " + s.raft.hull + "/100, room for " + raftCapacity(s) + (raftSize(s) === 1 ? "; enlarge with 2 raft parts and 1 rope for room for three" : "") + "; launch to sail, odds about " + Math.round(raftOdds(s) * 100) + "% in this weather with what you carry). " : (s.inv.raftpart || 0) ? "Raft parts in the pack: " + s.inv.raftpart + "/" + RAFT_PARTS + " (raft assembles them on the shore, room for two). " : "")
    + (dogPresent(s) || ["gone", "dead"].includes(dogOf(s).state) && dogOf(s).seen ? "Dog: " + dogLabel(s) + (dogOf(s).state === "wild" ? " at the edge of camp (feed the dog to win him over)" : dogOf(s).state === "taming" ? " (feed the dog to win him over)" : dogOf(s).state === "tamed" ? " (feed the dog, call the dog, tell the dog to stay)" : "") + ". " : "")
    + (dogWith(s) && weatherOf(s) !== "fog" ? (() => { const near = [...new Set(animals(world).filter(a => Math.abs(a.x - s.x) + Math.abs(a.y - s.y) <= 2 && ANIMALS[a.kind].hunt != null).map(a => ANIMALS[a.kind].sign))]; return near.length ? dogOf(s).name + " scents " + near.join(", ") + " nearby. " : ""; })() : "")
    + (Dreams.milestoneList(s).length ? "Milestones marked: " + Dreams.milestoneList(s).map(m => m.label.toLowerCase() + " (day " + m.day + ")").join(", ") + ". " : "")
    + (Dreams.DREAMS[s.omens?.dreamKind] && dayNum(s.time) - s.omens.dreamDay <= 1 ? "Last night: " + Dreams.DREAMS[s.omens.dreamKind].label + ". " : "")
    + (Dreams.OMENS[s.omens?.omenKind] && dayNum(s.time) - s.omens.omenDay <= 1 ? "Recent omen: " + Dreams.OMENS[s.omens.omenKind].label + ". " : "")
    + (s.legacyGift ? "Inherited from " + s.legacyGift.who + ": " + (Object.keys(s.legacyGift.skills).length ? Object.entries(s.legacyGift.skills).map(([k, xp]) => k + " level " + Ch.levelOf(xp)).join(", ") : "no skills") + ". " : "")
    + (s.rescue && !s.over ? "A rescue boat waits at " + s.rescue.x + "," + s.rescue.y + " with room for " + s.rescue.room + " for about " + Math.max(0, s.rescue.until - s.time) + " more hours. " : "")
    + "Signals seen: " + s.signalDays.length + "/" + ESCAPE_SIGNALS + (s.inv.mirror ? " (a signal mirror in the pack: flash it on a clear ship day)" : "") + ".";
}

// Short map legend for the prompt: tile codes and where the lake, forests and rocks are (centres only, to keep it small).
export function mapText(world) {
  const { w, h } = size(world), where = code => {
    let n = 0, sx = 0, sy = 0;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (world.rows[y][x] === code) { n++; sx += x; sy += y; }
    return n ? TERRAIN[code].name + " around " + Math.round(sx / n) + "," + Math.round(sy / n) : null;
  };
  return "MAP " + w + "x" + h + " (x right, y down): " + ["W", "F", "R", "S", "M", "H"].map(where).filter(Boolean).join("; ") + ".";
}
