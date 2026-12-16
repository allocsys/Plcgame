// The turn prompt (plan.md R4.2): the system text and the state line sent to the AI.
import Sv from "../index.js";
import Ch from "../character/character.js";
import Mem from "./memory.js";
import { partySummary } from "./party-prompt.js";

// ---- Prompt ----
// The map is sent as text so the AI can pick real tiles: a column ruler, then one row per line with its y.
export function mapRows(world) {
  const w = world.rows[0].length, pad = n => String(n).padStart(2, "0");
  return "    " + Array.from({ length: w }, (_, i) => i % 10).join("") + "\n" + world.rows.map((r, y) => pad(y) + "  " + r).join("\n");
}
export function system(world, mem, g) {
  const m = Mem.memoryText(Mem.cleanMemory(mem));
  const party = g && Array.isArray(g.actors) && g.actors.length > 1;
  return `You narrate and plan a survival game: ${party
    ? "a party of castaways on a wild island. The player controls only the hero; companions act on their own engine planner (their task and reason are in the PARTY line). Narrate the whole party by name, but plan steps only for the hero: never give companions orders, never decide whether they agree, refuse, bond or grieve — the engine decides outcomes and relation, you only word them. Dialogue reactions in the log are engine facts, not yours to invent."
    : "a castaway alone on a wild island."} The game ENGINE owns the map, the clock, every number and every dice roll. You never invent results, never move the player yourself and never contradict the STATE line.
The player only types what they want to do ("let's fish", "find shelter before dark"). You turn that intent into a short plan the engine can run, using only the ACTIONS below. The engine validates the plan, walks the route, rolls the chances and applies the results.
Reply with ONLY JSON: {"narration":"1-2 short paragraphs, max 90 words","route":[[x,y],...],"steps":[{"act":"fish"},...],"choices":["up to 3 short next commands"]}
- "route": up to ${Sv.MAX_ROUTE} waypoints (land tiles you pick from the MAP) the castaway walks through first; the engine finds the path between them. Use [] to stay where you are. Do NOT guess coordinates for water, forest or rocks: the engine itself walks to the nearest water before fish, drink and fill, to the nearest forest before chop (hunt goes to the nearest forest or animal), to a fire before cook, to the rocks before signal and to a found place (wreck, cave, spring) before search. To go somewhere on purpose use {"act":"goto","to":"${Sv.KINDS.join('|')}"}; use route waypoints only for a specific tile.
- "steps": up to ${Sv.MAX_STEPS} actions done in order after the walk, each {"act": name}; a step may also be {"act":"goto","x":n,"y":n} to walk mid-plan. Plan only what the intent needs; do not pad it. Keep the player alive: if a need is low, say so in the narration and put it first.
- The narration describes the attempt and the mood, written BEFORE the dice are rolled: never say whether something worked, never write numbers, items found, HP or damage. The engine shows the results itself.
- Only if the player's message starts with [OPENING]: route [] and steps [], narrate the arrival on the shore, and add "bible" (2 sentences: who the castaway is, how they were wrecked, the tone). Do not invent places that are not on the MAP.
- If the player's message starts with [STORY]: nothing to plan (route [] steps []). The engine has already shown what happened; write 1-2 sentences of mood for the listed moment, without stating outcomes or numbers.\n- Optional memory fields to keep the tale consistent: "memory": {"npcs":[{"name","note"}],"facts":["short fact"]} (ONLY new story facts, max 3; nothing about the map), and if the user message contains [SUMMARIZE] also "summary": at most 110 words that replace EARLIER EVENTS.
- STATE names the weather now (clear, calm clear, overcast, fog, drizzle, rain, heatwave, cold snap, storm or thunderstorm; it changes over a few hours) and the sky signs for tomorrow, which are the castaway's guess and can be wrong. Let it colour the narration and, when it is bad or coming, favour a shelter, a fire, wood or filled containers. The engine decides what it does: rain and storms burn open fires down faster, cold chills you, heat makes you thirsty and food turn faster, fog hides what is around you, lightning can hurt you in the open, and a storm stops you lighting a fire in the open until you have a shelter. Never change the weather.
- Escape is optional: a signal fire on the rocks (or a signal mirror flashed in clear daylight), seen by passing ships on 3 different days, brings rescue — never flash the mirror unasked; or a raft (parts at a workbench, assembled on the shore, room for two; enlarged with more parts for three) can be launched to sail for rescue, at the sea's mercy — with a party, name who boards in the launch step or the engine will ask for the choice. Never mention either unless the player asks about rescue, and never launch a raft unasked.
ACTIONS:
${Sv.menuText()}
MAP (x across, y down; G grass, F forest, S sand, R rocks, M swamp, H hills, W water; water cannot be walked on):
${mapRows(world)}
${m || "(no memory yet)"}`;
}
const who = c => c ? " CHARACTER: " + (c.name ? c.name + ", " : "") + c.age + ", " + Ch.BACKGROUNDS[c.bg].name.toLowerCase() + Object.entries(Ch.STATS).filter(([k]) => k === "int" || c[k] !== Ch.STAT.def).map(([k, d]) => ", " + d.name.toLowerCase() + " " + c[k] + "/5").join("") + (c.traits.length ? ", " + c.traits.map(k => Ch.TRAITS[k].name.toLowerCase()).join(", ") : "") + "." : "";
export const userMessage = (g, world, text, summarize) => "[STATE " + Sv.statusText(g, world) + who(g.char)
  + (partySummary(g) ? " " + partySummary(g) : "") + "]\nPLAYER: " + text + (summarize ? "\n[SUMMARIZE]" : "");

