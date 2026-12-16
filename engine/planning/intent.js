// Local intent parser: plain commands ("fish", "chop wood then light a fire") become a plan without an AI call.
// Split by topic (plan.md R4.3): intent-patterns.js holds the tables and regexes, intent-parse.js the
// strict matching (typos mended only when unambiguous), intent-suggest.js the suggested commands,
// intent-talk.js commands addressed to a companion (proposals and rationing, Companion C3/M5).
// Anything not plain returns null and goes to the AI. This file assembles the same Intent API.
import { parse } from "./intent-parse.js";
import { suggest, choices } from "./intent-suggest.js";
import { parseProposal } from "./intent-talk.js";

export default { parse, suggest, choices, parseProposal };
