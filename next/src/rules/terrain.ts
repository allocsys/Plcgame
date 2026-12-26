// Terrain codes and tile data, ported from the old engine/world/gen.js
// TERRAIN table (plan.md 6.2, 12.4). The old game expresses slow ground as a
// movement cost per tile; in real time that becomes a speed multiplier of
// 1 / cost, so swamp, hills and rocks (cost 2) halve walking speed while
// grass, forest and sand (cost 1) do not slow the actor. Water is the only
// impassable terrain, exactly as in the old game.

export type TerrainCode = "G" | "F" | "S" | "R" | "W" | "M" | "H";

export interface TerrainInfo {
  name: string;
  walk: boolean;
  cost: number;
}

export const TERRAIN: Record<TerrainCode, TerrainInfo> = {
  G: { name: "grass", walk: true, cost: 1 },
  F: { name: "forest", walk: true, cost: 1 },
  S: { name: "sand", walk: true, cost: 1 },
  R: { name: "rocks", walk: true, cost: 2 },
  W: { name: "water", walk: false, cost: 1 },
  M: { name: "swamp", walk: true, cost: 2 },
  H: { name: "hills", walk: true, cost: 2 },
};

export const TERRAIN_CODES: TerrainCode[] = ["G", "F", "S", "R", "W", "M", "H"];

// Structural view of a tile grid, so rules stay independent of sim state.
export interface TileGrid {
  width: number;
  height: number;
  tiles: string[];
  // Built walls and gates by "x,y" (plan.md 18). A wall stops everyone,
  // a gate only beasts.
  walls?: Record<string, "wall" | "gate">;
}

export const wallKey = (x: number, y: number): string => `${x},${y}`;

export function isTerrainCode(value: string): value is TerrainCode {
  return value in TERRAIN;
}

export function insideGrid(grid: TileGrid, x: number, y: number): boolean {
  return Number.isInteger(x) && Number.isInteger(y) && x >= 0 && y >= 0 && x < grid.width && y < grid.height;
}

// Terrain code at a tile, or null outside the grid (old tile()).
export function tileAt(grid: TileGrid, x: number, y: number): TerrainCode | null {
  if (!insideGrid(grid, x, y)) return null;
  const code = grid.tiles[y]?.[x];
  return code !== undefined && isTerrainCode(code) ? code : null;
}

// Old walkable(): outside the grid and water are impassable.
export function passable(grid: TileGrid, x: number, y: number): boolean {
  const code = tileAt(grid, x, y);
  return code !== null && TERRAIN[code].walk && grid.walls?.[wallKey(x, y)] !== "wall";
}

// Where an animal may step: gates are shut to it.
export function beastPassable(grid: TileGrid, x: number, y: number): boolean {
  return passable(grid, x, y) && !grid.walls?.[wallKey(x, y)];
}

// A* entering cost of a tile; Infinity when impassable.
export function moveCost(grid: TileGrid, x: number, y: number): number {
  const code = tileAt(grid, x, y);
  if (code === null || !passable(grid, x, y)) return Number.POSITIVE_INFINITY;
  return TERRAIN[code].cost;
}

// Walking-speed multiplier on a tile: 1 / old cost. Impassable or outside
// tiles report 1 so an actor somehow standing there can still walk out.
export function speedMultiplier(grid: TileGrid, x: number, y: number): number {
  const code = tileAt(grid, x, y);
  if (code === null || !TERRAIN[code].walk) return 1;
  return 1 / TERRAIN[code].cost;
}
