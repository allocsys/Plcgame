// Planner: looks past the current step (plan.md R4.3). materials.js gathers what the rest of a
// plan will consume before setting out; needs.js is what interrupts work and how soon; the
// due-*.js checks (camp and body, stores and sky, home and season) each return a step to do
// first, or null. Pure logic, no DOM; the engine hands in the few queries it uses (`q`).
// This file assembles the same Planner API.
import { MATERIALS, shortfalls } from "./materials.js";
import { NEEDS, caution, limit, pressing } from "./needs.js";
import { campDue, dressDue, DRESS_ACTS, coolDue, dryDue, DRY, healthDue, fireDue, predatorDue } from "./due-camp.js";
import { hangDue, fillDue, refillDue, toolDue, weatherDue, trapDue, comfortDue } from "./due-stores.js";
import { buildingDue, seasonDue, dogDue, recipeDue } from "./due-home.js";

export default { recipeDue, dogDue, seasonDue, buildingDue, comfortDue, weatherDue, trapDue, predatorDue, fireDue, healthDue, DRY, coolDue, dryDue, hangDue, fillDue, refillDue, toolDue, MATERIALS, NEEDS, DRESS_ACTS, caution, limit, shortfalls, pressing, campDue, dressDue };
