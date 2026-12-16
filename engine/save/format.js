// Save format (plan.md R4.2): version, caps, migrations from old formats, and the string cleaner.
// Bump SAVE_V and add a MIGRATIONS step only if a field changes shape.
import Sv from "../index.js";

export const SAVE_V = 7, MAX_LOG = 200, MAX_HIST = 60, MAX_SLOTS = 8, MAX_NAME = 30, MAX_FILE = 2e6, MAX_LEGACY = 5;
// One step per old save format. v3 added the game's name, v4 the character, v5 the mode (normal or permadeath) and the earlier castaways,
// v6 food batches in place of the fresh stamps (cleanState turns fresh[k] plus inv[k] into one batch), with drying racks,
// v7 tools with uses in place of spear: true (a held spear migrates at full uses) and garment wear (cleanState fills both).
export const MIGRATIONS = { 2: v => ({ ...v, v: 3, name: "" }), 3: v => ({ ...v, v: 4, g: { ...v.g, char: null } }), 4: v => ({ ...v, v: 5, mode: "normal", legacy: [], g: { ...v.g, camps: [] } }), 5: v => ({ ...v, v: 6, g: { ...v.g, racks: [], drying: [] } }),
  6: v => ({ ...v, v: 7, g: { ...v.g, tools: { ...Sv.emptyTools(), spear: v.g?.spear === true ? Sv.TOOLS.spear.uses : null }, wear: {} } }) };
export function migrate(v) {
  while (v && typeof v === "object" && v.v !== SAVE_V && Object.hasOwn(MIGRATIONS, v.v)) v = MIGRATIONS[v.v](v);
  return v;
}
export const str = (v, n) => typeof v === "string" ? v.trim().slice(0, n) : "";

