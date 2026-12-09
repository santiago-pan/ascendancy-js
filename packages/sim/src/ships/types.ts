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
 * `progress` is how far along the lane to `route[0]` it has come. Inside a
 * system a fleet holds orbit at one planet, or waits at the system's edge
 * where the lanes arrive; any ship can fly between them, but only ships with
 * a lane drive can leave.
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
  /** The planet in this system the fleet orbits; null at the system's edge, where lanes arrive. */
  orbit: PlanetId | null;
  /** A planet in this system the fleet is flying to. It gets there when the turn resolves. */
  bound: PlanetId | null;
  /** A planet in this system the fleet will settle once it is in orbit there. */
  colonize: PlanetId | null;
  /** An enemy colony in this system the fleet's troops will storm when the turn resolves. */
  invade: PlanetId | null;
  /** Sorted by id. */
  ships: Ship[];
}
