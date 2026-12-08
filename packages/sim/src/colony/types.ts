import type { BuildingId, TerrainId } from "@game/content";
import type { PlanetId } from "../galaxy/types";

export interface Tile {
  q: number;
  r: number;
  terrain: TerrainId;
  building: BuildingId | null;
}

/** Something a colony's industry is building: a building on a tile, or a ship at its shipyard. */
export type QueueItem =
  | {
      kind: "building";
      building: BuildingId;
      /** Tile index the building will be placed on. */
      tile: number;
    }
  | { kind: "ship"; design: number };

/** A settled planet. One colony per planet, so the planet id is the colony's id. */
export interface Colony {
  planetId: PlanetId;
  empireId: string;
  population: number;
  /** Food saved towards the next population point. */
  foodStore: number;
  radius: number;
  /** In hex order; see hex.ts. */
  tiles: Tile[];
  queue: QueueItem[];
  /** Industry spent so far on the head of the queue. */
  progress: number;
}
