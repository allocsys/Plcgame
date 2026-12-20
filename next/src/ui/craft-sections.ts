// How the Craft sheet's rows are sorted into sections (UI redesign): per
// tab, what can be made now, what is missing something, and what the host
// has not thought of yet. Pure: rows in, plain data out.
import { CRAFT_GROUPS } from "./craft-model.ts";
import type { CraftGroup, CraftRow } from "./craft-model.ts";
import { isHiddenKnowing } from "./lore-view.ts";

export type CraftSectionId = "ready" | "short" | "unthought" | "unseen";

export interface CraftSection {
  id: CraftSectionId;
  title: string;
  rows: CraftRow[];
}

export function craftSections(rows: CraftRow[], tab: CraftGroup): CraftSection[] {
  const inTab = rows.filter((row) => row.group === tab);
  const unseen = inTab.filter((row) => isHiddenKnowing(row.knowing))
    .sort((a, b) => Number(b.knowing === "glimpsed") - Number(a.knowing === "glimpsed"));
  const shown = inTab.filter((row) => !isHiddenKnowing(row.knowing));
  const ready = shown.filter((row) => row.ready);
  const short = shown.filter((row) => !row.ready && !row.unthought);
  const unthought = shown.filter((row) => !row.ready && row.unthought);
  const sections: CraftSection[] = [];
  if (ready.length) sections.push({ id: "ready", title: "Ready now", rows: ready });
  if (short.length) sections.push({ id: "short", title: "Missing something", rows: short });
  if (unthought.length) sections.push({ id: "unthought", title: "Not thought of yet", rows: unthought });
  if (unseen.length) sections.push({ id: "unseen", title: "Not yet understood", rows: unseen });
  return sections;
}

// How many recipes can be made now, per tab (the green count on each tab).
export function readyCounts(rows: CraftRow[]): Record<CraftGroup, number> {
  const counts = {} as Record<CraftGroup, number>;
  for (const group of CRAFT_GROUPS) counts[group.id] = 0;
  for (const row of rows) if (row.ready) counts[row.group] += 1;
  return counts;
}

// True when some ingredient chip shows a shortfall (the chips already say
// what is missing, so the sim's reason is not repeated).
export function isShort(row: CraftRow): boolean {
  return row.chips.some((chip) => chip.have < chip.need);
}
