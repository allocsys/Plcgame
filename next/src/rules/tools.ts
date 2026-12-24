// Tools and wear, ported from engine/items/tools.js (S6-T1).
// actor.tools[k] is uses left: absent = never had one, 0 = broken
// (known, so it is remade), above 0 = in hand. A use is one attempt
// at the job the tool helps with, win or lose, so the bonus is there
// for the last use and gone after it. Repair costs about half the
// recipe and restores full uses, but only before it breaks; a broken
// tool is made again. bench: making (and mending) it needs a
// workbench to stand at; the early tools and sewing kit are hand work.

import { GARMENTS, garmentDef } from "./gear.ts";

export interface ToolDef {
  name: string;
  icon: string;
  uses: number;
  make: Record<string, number>;
  repair: Record<string, number>;
  bench?: boolean;
  info: string;
}

export const TOOLS: Readonly<Record<string, ToolDef>> = {
  spear: { name: "spear", icon: "spear", uses: 20, make: { wood: 1 }, repair: { leaves: 1 }, info: "better fishing and hunting, and a boar fight" },
  axe: { name: "stone axe", icon: "axe", uses: 30, make: { stones: 2, wood: 1 }, repair: { stones: 1 }, info: "chop brings in one more wood" },
  knife: { name: "stone knife", icon: "knife", uses: 40, make: { stones: 2 }, repair: { stones: 1 }, info: "a kill gives one more meat, and a deer or boar one more hide" },
  line: { name: "fishing line", icon: "line", uses: 15, make: { leaves: 4, wood: 1 }, repair: { leaves: 2 }, info: "fishing is 15% likelier to catch" },
  hammer: { name: "hammer", icon: "hammer", uses: 30, make: { wood: 2, stones: 1 }, repair: { wood: 1 }, bench: true, info: "building work goes two ticks faster" },
  saw: { name: "saw", icon: "saw", uses: 25, make: { wood: 1, stones: 2 }, repair: { stones: 1 }, bench: true, info: "chop also saws 2 planks and one more wood" },
  shovel: { name: "shovel", icon: "shovel", uses: 30, make: { wood: 2, stones: 1 }, repair: { wood: 1 }, bench: true, info: "dig clay twice as fast and twice as much; a storage pit or garden is dug two ticks faster" },
  rod: { name: "fishing rod", icon: "rod", uses: 20, make: { wood: 2, leaves: 2 }, repair: { leaves: 1 }, bench: true, info: "fishing is 25% likelier to catch, better than a line" },
  bow: { name: "bow", icon: "bow", uses: 25, make: { wood: 2, leaves: 2 }, repair: { leaves: 1 }, bench: true, info: "hunt from a distance with arrows: likelier, and nothing charges or bites" },
  // Village ladder rung 4 (plan.md 16): iron tools, smelted iron from a kiln.
  ironaxe: { name: "iron axe", icon: "ironaxe", uses: 60, make: { iron: 2, wood: 1 }, repair: { iron: 1 }, bench: true, info: "chop brings in two more wood, and it lasts twice as long as stone" },
  ironknife: { name: "iron knife", icon: "ironknife", uses: 80, make: { iron: 2, wood: 1 }, repair: { iron: 1 }, bench: true, info: "a kill gives two more meat, and a deer or boar two more hides" },
  ironpick: { name: "iron pick", icon: "ironpick", uses: 60, make: { iron: 2, wood: 1 }, repair: { iron: 1 }, bench: true, info: "gathering at the mine brings one more stone and turns up ore far more often" },
  // High medieval rung (ERA-5, plan.md 17): an iron share on the plough, worth more than a hoe.
  plough: { name: "plough", icon: "plough", uses: 40, make: { iron: 2, wood: 2 }, repair: { iron: 1 }, bench: true, info: "a garden plot gives 3 more portions at harvest, one more than a hoe" },
  // Renaissance rungs (plan.md 20). Neither wears: one in the household serves everyone.
  spyglass: { name: "spyglass", icon: "spyglass", uses: 1, make: { clay: 4, wood: 2 }, repair: { clay: 1 }, bench: true, info: "a prowling beast is seen as it comes out of the dark, not when it is already close" },
  clock: { name: "clock", icon: "clock", uses: 1, make: { iron: 3, planks: 2 }, repair: { iron: 1 }, bench: true, info: "the household keeps hours: all skilled work goes a tenth faster" },
  press: { name: "printing press", icon: "press", uses: 1, make: { iron: 3, planks: 6 }, repair: { iron: 1 }, bench: true, info: "new ideas are read of, so a planted one raises half the suspicion" },
  hoe: { name: "hoe", icon: "hoe", uses: 30, make: { wood: 2, stones: 1 }, repair: { wood: 1 }, info: "a garden plot gives 2 more portions at harvest" },
  needle: { name: "sewing kit", icon: "needle", uses: 25, make: { feathers: 1, leaves: 2 }, repair: { leaves: 1 }, info: "garments cost half to sew and half to mend" },
  mortar: { name: "mortar", icon: "mortar", uses: 20, make: { stones: 2, wood: 1 }, repair: { stones: 1 }, bench: true, info: "grind 2 herbs into medicine that treats injury and illness together" },
};

export function toolDef(id: string | null | undefined): ToolDef | undefined {
  return id !== null && id !== undefined && Object.hasOwn(TOOLS, id) ? TOOLS[id] : undefined;
}

export type ToolsState = Record<string, number>;

// The jobs a hammer speeds (and wears on).
export const BUILD_ACTS: readonly string[] = [
  "shelter", "rack", "hut", "expand", "insulate", "storage",
  "firepit", "lookout", "garden", "bench", "kiln", "wellhouse", "mill",
];

// The jobs each tool is used (and worn) on. Fish/hunt/chop/dig wear
// in their effects (rod replaces line, bow replaces spear); build
// jobs wear hammer (and shovel for pit/garden) on completion.
export const TOOL_FOR: Readonly<Record<string, readonly string[]>> = {
  fish: ["spear", "line", "rod"],
  hunt: ["spear", "knife", "ironknife", "bow"],
  chop: ["axe", "ironaxe", "saw"],
  gather: ["ironpick"],
  dig: ["shovel"],
  ...Object.fromEntries(BUILD_ACTS.map((a) => [
    a, a === "storage" || a === "garden" ? ["hammer", "shovel"] : ["hammer"],
  ])),
};

export function toolUses(tools: ToolsState, k: string): number | null {
  const def = toolDef(k);
  if (!def) return null;
  const u = tools[k];
  return Number.isInteger(u) ? Math.max(0, Math.min(def.uses, u as number)) : null;
}
export function hasTool(tools: ToolsState, k: string): boolean {
  return (toolUses(tools, k) ?? 0) > 0;
}
export function toolKnown(tools: ToolsState, k: string): boolean {
  return toolUses(tools, k) !== null;
}
export function toolNearly(tools: ToolsState, k: string): boolean {
  const u = toolUses(tools, k);
  const def = toolDef(k);
  return !!def && u !== null && u > 0 && u <= Math.ceil(def.uses / 4);
}

// Spend one use. Returns a note when it breaks or crosses into
// nearly worn out, else null (old useTool).
export function useTool(tools: ToolsState, k: string): string | null {
  const def = toolDef(k);
  if (!def || !hasTool(tools, k)) return null;
  tools[k] = (toolUses(tools, k) as number) - 1;
  const left = tools[k] as number;
  return left === 0 ? `Your ${def.name} breaks.`
    : left === Math.ceil(def.uses / 4) ? `Your ${def.name} is nearly worn out.` : null;
}

// What sewing a garment costs this castaway: a sewing kit in hand
// halves every material (never below one).
export function garmentMake(
  tools: ToolsState, k: string,
): Record<string, number> | null {
  const g = garmentDef(k);
  if (!g?.make) return null;
  return hasTool(tools, "needle")
    ? Object.fromEntries(Object.entries(g.make).map(([m, n]) => [m, Math.max(1, Math.ceil(n / 2))]))
    : { ...g.make };
}

// What mending a tool or garment costs, or null when there is
// nothing to mend. Garments: half the sewing, or leaves to patch
// clothes not made here; the sewing kit halves mending too. A
// broken tool (0 uses) cannot be mended; it is made again.
// owned/wear describe the garment side (worn or in the pack).
export function repairCost(
  tools: ToolsState,
  item: string,
  garment?: { owned: boolean; wear: number | undefined },
): Record<string, number> | null {
  const tool = toolDef(item);
  if (tool) {
    const u = toolUses(tools, item);
    return u !== null && u > 0 && u < tool.uses ? { ...tool.repair } : null;
  }
  const g = garmentDef(item);
  if (!g || !garment?.owned) return null;
  if (!Number.isInteger(garment.wear) || (garment.wear as number) >= g.life) return null;
  const cost = g.make
    ? Object.fromEntries(Object.entries(g.make).map(([m, n]) => [m, Math.ceil(n / 2)]))
    : { leaves: 2 };
  return hasTool(tools, "needle")
    ? Object.fromEntries(Object.entries(cost).map(([m, n]) => [m, Math.max(1, Math.ceil(n / 2))]))
    : cost;
}

// The tool work a job needs first: a known tool broken (remake) or
// nearly worn out (repair). A tool never had is not made unasked.
export interface ToolWork { tool: string; name: string; step: string; cost: Record<string, number> }
export function toolWork(
  tools: ToolsState, act: string, arrows = 0,
): ToolWork[] {
  return (TOOL_FOR[act] ?? []).filter((k) =>
    !(act === "fish" && k === "line" && toolKnown(tools, "rod")) &&
    !(act === "hunt" && k === "spear" && hasTool(tools, "bow") && arrows > 0),
  ).flatMap((k) => {
    const def = TOOLS[k] as ToolDef;
    return toolUses(tools, k) === 0
      ? [{ tool: k, name: def.name, step: "make", cost: { ...def.make } }]
      : toolNearly(tools, k)
        ? [{ tool: k, name: def.name, step: "repair", cost: { ...def.repair } }] : [];
  });
}

// Iron over stone (plan.md 16, rung 4): the better blade stands in for the
// stone one, never stacked. Extra wood a chop brings in, extra meat and
// hides a kill gives, and what the pick adds at the mine.
export const IRON_PICK_ORE = 0.25; // added to MINE_ORE_CHANCE
export function axeBonus(tools: ToolsState): number {
  return hasTool(tools, "ironaxe") ? 2 : hasTool(tools, "axe") ? 1 : 0;
}
export function knifeBonus(tools: ToolsState): number {
  return hasTool(tools, "ironknife") ? 2 : hasTool(tools, "knife") ? 1 : 0;
}
// The blade that wears: iron when it is in hand, else the stone one.
export function bladeOf(tools: ToolsState, iron: string, stone: string): string {
  return hasTool(tools, iron) ? iron : stone;
}

// Chance bonus (old conditions.js chance): spear helps fish/hunt,
// a rod helps fishing a little more on top. Axe/knife/saw add flat
// amounts in their acts; line and bow help through plenty below.
export function toolChanceBonus(tools: ToolsState, act: string): number {
  return (hasTool(tools, "spear") ? (act === "fish" ? 0.15 : act === "hunt" ? 0.1 : 0) : 0) +
    (act === "fish" && hasTool(tools, "rod") ? 0.1 : 0);
}

// Plenty bonus (old conditions.js plenty): spear, rod over line
// (never stacked), bow with arrows, bare-handed digging is worse.
export function toolPlentyBonus(tools: ToolsState, act: string, arrows = 0): number {
  return (hasTool(tools, "spear") ? (act === "fish" ? 0.2 : act === "hunt" ? 0.15 : 0) : 0) +
    (act === "fish" ? (hasTool(tools, "rod") ? 0.25 : hasTool(tools, "line") ? 0.15 : 0) : 0) +
    (act === "hunt" && hasTool(tools, "bow") && arrows > 0 ? 0.15 : 0) +
    (act === "dig" && !hasTool(tools, "shovel") ? -0.2 : 0);
}

// Duration share from tools (old ticksFor): a hammer speeds
// building by two ticks, a shovel digging a pit or plot by two
// more (three off at most, never under three ticks); digging clay
// by hand takes twice as long. Returned as a share of the base
// duration so real-time seconds scale the same way.
export function toolDurationShare(
  tools: ToolsState, act: string, oldTicks: number,
): number {
  if (BUILD_ACTS.includes(act)) {
    const saved = Math.min(3,
      (hasTool(tools, "hammer") ? 2 : 0) +
      (hasTool(tools, "shovel") && (act === "storage" || act === "garden") ? 2 : 0));
    return Math.max(3, oldTicks - saved) / oldTicks;
  }
  if (act === "dig" && !hasTool(tools, "shovel")) return (oldTicks + 2) / oldTicks;
  return 1;
}

// Clean a saved tools record: known tools only, clamped uses;
// anything unreadable is a tool never had (old cleanTools).
export function cleanTools(v: unknown): ToolsState {
  const out: ToolsState = {};
  if (!v || typeof v !== "object") return out;
  const rec = v as Record<string, unknown>;
  for (const k of Object.keys(TOOLS)) {
    const u = rec[k];
    if (Number.isInteger(u)) {
      out[k] = Math.max(0, Math.min((TOOLS[k] as ToolDef).uses, u as number));
    }
  }
  return out;
}

export { GARMENTS };

// The hand slot (plan.md section 18). These are kit or household
// things, never held; every other tool only helps from the hand.
const NOT_HELD = new Set(["needle", "mortar", "spyglass", "clock", "press"]);
export function isHandTool(k: string): boolean {
  return !!toolDef(k) && !NOT_HELD.has(k);
}
// The tools that count right now. hand undefined: no hand slot
// (companions and the old game), so all of them do.
export function inHand(actor: { tools: ToolsState; hand?: string | null }): ToolsState {
  if (actor.hand === undefined) return actor.tools;
  return Object.fromEntries(Object.entries(actor.tools)
    .filter(([k]) => k === actor.hand || !isHandTool(k)));
}

// New play: a job a tool helps with takes longer with nothing fitting
// in hand (plan.md section 18). No hand slot, no change.
export function bareHandShare(
  actor: { tools: ToolsState; hand?: string | null }, act: string,
): number {
  if (actor.hand === undefined || act === "gather") return 1;
  const fits = TOOL_FOR[act];
  if (!fits || fits.some((k) => hasTool(inHand(actor), k))) return 1;
  return act === "chop" ? 2 : 1.5;
}
