import type { PartId } from "@game/content";
import type { PlanetId, SystemId } from "../galaxy/types";

export type DesignId = number;
export type FleetId = number;
export type ShipId = number;

/** A ship blueprint: one hull plus components. Designs never change once saved. */
export interface ShipDesign {
  id: DesignId;
  name: string;
  hull: PartId;
  parts: PartId[];
}

export interface Ship {
  id: ShipId;
  /** One of the owning empire's designs. */
  design: DesignId;
  /** Hit points lost and not yet repaired. */
  damage: number;
}

/**
 * A group of ships that moves together. Fleets sit at a system, or travel
 * along a lane between two: `systemId` is where it is (or last left) and
 * `progress` is how far along the lane to `route[0]` it has come.
 */
export interface Fleet {
  id: FleetId;
  empireId: string;
  name: string;
  systemId: SystemId;
  /** Systems still to reach, next first. Empty when holding position. */
  route: SystemId[];
  /** Distance covered on the lane from systemId to route[0]. In transit when > 0. */
  progress: number;
  /** A planet in this system the fleet will settle when the turn resolves. */
  colonize: PlanetId | null;
  /** An enemy colony in this system the fleet's troops will storm when the turn resolves. */
  invade: PlanetId | null;
  /** Sorted by id. */
  ships: Ship[];
}
