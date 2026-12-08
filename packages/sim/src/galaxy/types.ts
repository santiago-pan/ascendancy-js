/** Galaxy data. Plain JSON-safe data, like the rest of GameState. */

export type SystemId = number;
export type PlanetId = number;
export type LaneId = number;

export type GalaxySize = "small" | "medium" | "large";

/** Spectral class, coolest to hottest. */
export type StarClass = "M" | "K" | "G" | "F" | "A" | "B";

export type PlanetSize = "tiny" | "small" | "medium" | "large" | "huge";

export type PlanetKind =
  | "terran"
  | "ocean"
  | "jungle"
  | "arid"
  | "desert"
  | "tundra"
  | "ice"
  | "barren"
  | "volcanic"
  | "toxic"
  | "gas";

/** Where an orbit sits relative to the star's temperate band. */
export type OrbitZone = "hot" | "temperate" | "cold";

/** Integer coordinates, so distances are exact on every platform. */
export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface Planet {
  /** Index into Galaxy.planets. */
  id: PlanetId;
  systemId: SystemId;
  /** 1 = innermost. Unique within a system. */
  orbit: number;
  name: string;
  size: PlanetSize;
  kind: PlanetKind;
  zone: OrbitZone;
}

export interface StarSystem {
  /** Index into Galaxy.systems. */
  id: SystemId;
  name: string;
  position: Vec3;
  starClass: StarClass;
  /** Sorted by orbit. */
  planetIds: PlanetId[];
}

/** An undirected star lane. Always a < b. */
export interface Lane {
  id: LaneId;
  a: SystemId;
  b: SystemId;
  /** Euclidean length, rounded. Will drive travel time in M5. */
  length: number;
}

export interface Galaxy {
  size: GalaxySize;
  systems: StarSystem[];
  planets: Planet[];
  /** Sorted by (a, b). */
  lanes: Lane[];
}
