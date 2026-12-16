// Tools: uses left per tool (null = never had, 0 = broken), what each job wears,
// mending and garment-sewing costs, and the remake/repair work a job needs first.
import { clamp, isInt } from "../core/util.js";
import { GARMENTS } from "./clothing.js";

// ---- Tools ----
// s.tools[k] is uses left: null = never had one, 0 = broken (he knows the tool, so the planner remakes it), above 0 = in hand.
// A use is one attempt at the job the tool helps with, win or lose, so the bonus is there for the last use and gone after it.
// repair costs about half the recipe and restores full uses, but only before it breaks; a broken tool is made again.
// bench: making (and mending) it needs a workbench to stand at (expansion F). The four old tools and the
// sewing kit are hand work anywhere, so the early game is unchanged; the advanced tools are bench work.
export const TOOLS = {
  spear: { name: "spear", icon: "spear", uses: 20, make: { wood: 1 }, repair: { leaves: 1 }, info: "better fishing and hunting, and a boar fight" }, // mended with a leaf binding, cheaper than a new shaft
  axe: { name: "stone axe", icon: "axe", uses: 30, make: { stones: 2, wood: 1 }, repair: { stones: 1 }, info: "chop brings in one more wood" },
  knife: { name: "stone knife", icon: "knife", uses: 40, make: { stones: 2 }, repair: { stones: 1 }, info: "a kill gives one more meat, and a deer or boar one more hide" },
  line: { name: "fishing line", icon: "line", uses: 15, make: { leaves: 4, wood: 1 }, repair: { leaves: 2 }, info: "fishing is 15% likelier to catch" },
  hammer: { name: "hammer", icon: "hammer", uses: 30, make: { wood: 2, stones: 1 }, repair: { wood: 1 }, bench: true, info: "building work goes two ticks faster" },
  saw: { name: "saw", icon: "saw", uses: 25, make: { wood: 1, stones: 2 }, repair: { stones: 1 }, bench: true, info: "chop also saws 2 planks and one more wood" },
  shovel: { name: "shovel", icon: "shovel", uses: 30, make: { wood: 2, stones: 1 }, repair: { wood: 1 }, bench: true, info: "dig clay twice as fast and twice as much; a storage pit or garden is dug two ticks faster" },
  rod: { name: "fishing rod", icon: "rod", uses: 20, make: { wood: 2, leaves: 2 }, repair: { leaves: 1 }, bench: true, info: "fishing is 25% likelier to catch, better than a line" },
  bow: { name: "bow", icon: "bow", uses: 25, make: { wood: 2, leaves: 2 }, repair: { leaves: 1 }, bench: true, info: "hunt from a distance with arrows: likelier, and nothing charges or bites" },
  needle: { name: "sewing kit", icon: "needle", uses: 25, make: { feathers: 1, leaves: 2 }, repair: { leaves: 1 }, info: "garments cost half to sew and half to mend" },
  mortar: { name: "mortar", icon: "mortar", uses: 20, make: { stones: 2, wood: 1 }, repair: { stones: 1 }, bench: true, info: "grind 2 herbs into medicine that treats injury and illness together" }
};

export const emptyTools = () => Object.fromEntries(Object.keys(TOOLS).map(k => [k, null]));

export const BUILD_ACTS = ["shelter", "rack", "hut", "expand", "insulate", "storage", "firepit", "lookout", "garden", "bench"]; // the jobs a hammer speeds (and wears on)

export const TOOL_FOR = { fish: ["spear", "line", "rod"], hunt: ["spear", "knife", "bow"], chop: ["axe", "saw"], dig: ["shovel"],
  ...Object.fromEntries(BUILD_ACTS.map(a => [a, a === "storage" || a === "garden" ? ["hammer", "shovel"] : ["hammer"]])) }; // the jobs each tool is used (and worn) on

export const toolUses = (s, k) => isInt(s.tools?.[k]) ? clamp(s.tools[k], 0, TOOLS[k].uses) : k === "spear" && s.spear === true ? TOOLS.spear.uses : null;

export const hasTool = (s, k) => toolUses(s, k) > 0;

export const toolKnown = (s, k) => toolUses(s, k) !== null;

export const toolNearly = (s, k) => { const u = toolUses(s, k); return u > 0 && u <= Math.ceil(TOOLS[k].uses / 4); };

// Spend one use. Returns a note when it breaks or crosses into nearly worn out, else null.
export function useTool(s, k) {
  if (!hasTool(s, k)) return null;
  s.tools = { ...emptyTools(), ...s.tools, [k]: toolUses(s, k) - 1 };
  delete s.spear;
  const left = s.tools[k];
  return left === 0 ? "Your " + TOOLS[k].name + " breaks." : left === Math.ceil(TOOLS[k].uses / 4) ? "Your " + TOOLS[k].name + " is nearly worn out." : null;
}

// What mending a tool or garment costs, or null when there is nothing to mend. Garments: half the sewing, or leaves to patch
// clothes he did not make. A broken tool (0 uses) cannot be mended; it is made again at full recipe cost.
// What sewing a garment costs this castaway: a sewing kit in hand halves every material (never below one).
export const garmentMake = (s, k) => { const g = GARMENTS[k]; if (!g?.make) return null;
  return hasTool(s, "needle") ? Object.fromEntries(Object.entries(g.make).map(([m, n]) => [m, Math.max(1, Math.ceil(n / 2))])) : { ...g.make }; };

export function repairCost(s, item) {
  if (TOOLS[item]) { const u = toolUses(s, item); return u > 0 && u < TOOLS[item].uses ? TOOLS[item].repair : null; }
  const g = GARMENTS[item];
  if (!g || !(s.worn?.[g.slot] === item || (s.gear || []).includes(item)) || !isInt(s.wear?.[item]) || s.wear[item] >= g.life) return null;
  const cost = g.make ? Object.fromEntries(Object.entries(g.make).map(([m, n]) => [m, Math.ceil(n / 2)])) : { leaves: 2 };
  return hasTool(s, "needle") ? Object.fromEntries(Object.entries(cost).map(([m, n]) => [m, Math.max(1, Math.ceil(n / 2))])) : cost; // the kit halves mending too
}

// The tool work a job needs first: [{ tool, step }] for a known tool that is broken (remake) or nearly worn out (repair).
// A tool he has never had is not made unasked here; the spear has its own learning rule (wantsSpear).
export const toolWork = (s, act) => (TOOL_FOR[act] || []).filter(k =>
  !(act === "fish" && k === "line" && toolKnown(s, "rod")) && // a rod replaces the line, broken or not
  !(act === "hunt" && k === "spear" && hasTool(s, "bow") && s.inv?.arrows > 0)).flatMap(k => // bow shots do not wear the spear
  toolUses(s, k) === 0 ? [{ tool: k, name: TOOLS[k].name, step: k === "spear" ? { act: "spear" } : { act: "make", item: k }, cost: TOOLS[k].make }]
    : toolNearly(s, k) ? [{ tool: k, name: TOOLS[k].name, step: { act: "repair", item: k }, cost: TOOLS[k].repair }] : []);

// Tools from a save or a camp's loot: uses left per tool, validated. A pre-tools save (or loot) has spear: true, which
// becomes a spear at full uses; anything else unreadable is a tool never had.
export const cleanTools = v => Object.fromEntries(Object.keys(TOOLS).map(k =>
  [k, isInt(v?.tools?.[k]) ? clamp(v.tools[k], 0, TOOLS[k].uses) : k === "spear" && v?.spear === true ? TOOLS.spear.uses : null]));
