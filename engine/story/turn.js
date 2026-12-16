// Turn helpers for the survival game: everything the app does that needs no DOM, so the tests can cover it.
// Split by topic (plan.md R4.2): prompt.js builds the prompt, reply.js turns the AI reply into a safe plan,
// events.js turns engine events into log lines and a timeline, item-menu.js is the pack-item menu,
// narration.js decides when the AI is called; save/format.js, save/games.js and save/permadeath.js
// hold the save version and migrations, named games and legacy. This file assembles the same Turn API.
import Steps from "../planning/steps.js";
import { SAVE_V, MAX_LOG, MAX_HIST, MAX_SLOTS, MAX_NAME, MAX_LEGACY } from "../save/format.js";
import { cleanHistory, cleanLog, fresh, cleanSave, cleanSlots, putSlot, exportSave, importSave } from "../save/games.js";
import { cleanLegacy, isLocked, journalOf, deathRecord, GAPS, rollGap, gapText, continueLegacy, finds, campFacts, findFacts } from "../save/permadeath.js";
import { mapRows, system, userMessage } from "./prompt.js";
import { parseReply, cleanChoices, cleanUpdate, readReply } from "./reply.js";
import { logLines, timeline, PLAY_MAX_MS, PACE, STEP_MS, ease, instantPlayback, outcome, localPlan, localHistory, endText } from "./events.js";
import { ITEM_NAMES, itemMenu } from "./item-menu.js";
import { startMarks, moments, partySnapshot, thinkingLine, storyMessage, narrate } from "./narration.js";
import { PARTY_PROMPT, partySummary } from "./party-prompt.js";

export default { stageAt: Steps.stageAt, ITEM_NAMES, itemMenu, MAX_SLOTS, MAX_NAME, cleanSlots, putSlot, exportSave, importSave, SAVE_V, MAX_LOG, MAX_HIST, mapRows, system, userMessage, parseReply, cleanChoices, cleanUpdate, readReply, logLines, timeline, PLAY_MAX_MS, PACE, STEP_MS, ease, instantPlayback, outcome, localPlan, localHistory, startMarks, moments, partySnapshot, thinkingLine, storyMessage, narrate, endText, PARTY_PROMPT, partySummary, cleanHistory, cleanLog, fresh, cleanSave, cleanLegacy, isLocked, journalOf, deathRecord, GAPS, rollGap, gapText, continueLegacy, finds, campFacts, findFacts, MAX_LEGACY };
