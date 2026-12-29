// The shape of a world entity and its constructor. Split out of
// state.ts (at the 400-line cap) with no behaviour change; state.ts
// re-exports these, so every existing import keeps working. Ids are
// plain numbers and strings here, which keeps this file free of a
// cycle with state.ts.
import type { EntityKind, StockState } from "../rules/entities.ts";

export interface EntityState {
  id: number;
  kind: EntityKind | string;
  x: number;
  y: number;
  tile: string;
  stocks: Record<string, StockState>;
  lit: boolean;
  fuelSteps: number;
  item: string | null;
  count: number;
  species: string | null;
  // Predator/dog reuse animalMode/modeSteps/heading/home.
  setStep: number;
  usesLeft: number;
  // Buildings/sites (S6-T1): shelter hut flag, tent capacity and
  // insulation, firepit level, garden planting, storage contents,
  // site seen/looted. Defaults are the un-upgraded building.
  hut: boolean;
  cap: number;
  ins: number;
  level: number;
  plantedStep: number;
  doneStep: number;
  stored: StoredStack[];
  seen: boolean;
  looted: boolean;
  // Drying rack batches (kind/count/doneStep, doneStep moves
  // with the weather rate) and the raft's hull/size on its
  drying: DryingBatch[];
  hull: number;
  size: number;
  homeX: number;
  homeY: number;
  heading: number;
  animalMode: string;
  modeSteps: number;
  hp?: number; // a hunter hurt in a fight (new play)
  built?: boolean; // a well the player sank (a site, but his to take down)
  open?: boolean; // a gate the daimon opened (C-4): beasts may pass
}

// Food in a storage pit: stockedStep is when it was gathered,
// storedStep when it went in; pit time ages at STORE_RATE.
export interface DryingBatch {
  kind: string;
  count: number;
  doneStep: number;
}

export interface StoredStack {
  item: string;
  count: number;
  stockedStep: number;
  storedStep: number;
}

export function makeEntity(
  id: number,
  kind: EntityKind | string,
  x: number,
  y: number,
  tile = "",
  stocks: Record<string, StockState> = {},
): EntityState {
  return {
    id, kind, x, y, tile, stocks, lit: false, fuelSteps: 0, item: null, count: 0,
    species: null, homeX: x, homeY: y, heading: 0, animalMode: "", modeSteps: 0,
    setStep: 0, usesLeft: 0,
    hut: false, cap: 1, ins: 0, level: 0, plantedStep: -1, doneStep: -1,
    stored: [], seen: false, looted: false,
    drying: [], hull: 100, size: 1,
  };
}
