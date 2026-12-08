import type { GalaxySize, OrbitZone, PlanetKind, PlanetSize, StarClass } from "./types";

/**
 * Generation tables. These are tuning data; they move to packages/content
 * once it exists (M3). Weighted tables are arrays, not objects, so iteration
 * order is fixed and obvious.
 */

export interface GalaxySizeSpec {
  systems: number;
  /** Horizontal radius of the cluster's ellipsoid. */
  radius: number;
  /** Closest two stars may be. */
  minSpacing: number;
  maxEmpires: number;
}

export const GALAXY_SIZES: Record<GalaxySize, GalaxySizeSpec> = {
  small: { systems: 24, radius: 600, minSpacing: 150, maxEmpires: 4 },
  medium: { systems: 48, radius: 800, minSpacing: 160, maxEmpires: 6 },
  large: { systems: 96, radius: 1000, minSpacing: 165, maxEmpires: 8 },
};

/** The cluster is an oblate ellipsoid: vertical radius = radius × this. */
export const VERTICAL_FLATTENING = 0.45;

/** Highest orbit number a planet can occupy. */
export const MAX_ORBIT = 7;

export interface StarClassSpec {
  weight: number;
  minPlanets: number;
  maxPlanets: number;
  /** Inclusive orbit range of the temperate band. */
  temperate: readonly [number, number];
}

export const STAR_CLASSES: readonly (readonly [StarClass, StarClassSpec])[] = [
  ["M", { weight: 30, minPlanets: 1, maxPlanets: 4, temperate: [1, 2] }],
  ["K", { weight: 22, minPlanets: 1, maxPlanets: 5, temperate: [2, 3] }],
  ["G", { weight: 18, minPlanets: 2, maxPlanets: 6, temperate: [3, 4] }],
  ["F", { weight: 12, minPlanets: 2, maxPlanets: 6, temperate: [3, 5] }],
  ["A", { weight: 10, minPlanets: 1, maxPlanets: 5, temperate: [4, 5] }],
  ["B", { weight: 8, minPlanets: 1, maxPlanets: 4, temperate: [5, 6] }],
];

export const PLANET_KINDS_BY_ZONE: Record<OrbitZone, readonly (readonly [PlanetKind, number])[]> = {
  hot: [
    ["volcanic", 3],
    ["barren", 3],
    ["desert", 3],
    ["toxic", 2],
    ["arid", 1],
    ["gas", 1],
  ],
  temperate: [
    ["terran", 3],
    ["ocean", 2],
    ["jungle", 2],
    ["arid", 2],
    ["desert", 1],
    ["tundra", 1],
    ["barren", 1],
    ["toxic", 1],
    ["gas", 1],
  ],
  cold: [
    ["gas", 4],
    ["ice", 3],
    ["tundra", 2],
    ["barren", 2],
    ["toxic", 1],
  ],
};

export const PLANET_SIZES: readonly (readonly [PlanetSize, number])[] = [
  ["tiny", 1],
  ["small", 3],
  ["medium", 4],
  ["large", 2],
  ["huge", 1],
];

/** Gas giants are always big. */
export const GAS_GIANT_SIZES: readonly (readonly [PlanetSize, number])[] = [
  ["large", 2],
  ["huge", 1],
];

/** Extra lanes beyond the minimal network: chance each candidate is added. */
export const EXTRA_LANE_CHANCE = 0.3;
/** Extra lanes are only added between systems with fewer lanes than this. */
export const EXTRA_LANE_MAX_DEGREE = 4;
/** Extra lanes are at most this many times minSpacing long. */
export const EXTRA_LANE_MAX_LENGTH = 2.5;
