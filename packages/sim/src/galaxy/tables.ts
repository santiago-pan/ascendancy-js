import { CONTENT, type GalaxySize, type StarClass } from "@game/content";

/**
 * Generation tables, read from packages/content (galaxy.json).
 * Re-exported here in the shapes the generator uses.
 */

const g = CONTENT.galaxy;

export type GalaxySizeSpec = (typeof g.sizes)[GalaxySize];
export const GALAXY_SIZES = g.sizes;
export const VERTICAL_FLATTENING = g.verticalFlattening;
export const MAX_ORBIT = g.maxOrbit;

export type StarClassSpec = (typeof g.starClasses)[number];
export const STAR_CLASSES: readonly (readonly [StarClass, StarClassSpec])[] = g.starClasses.map(
  (s) => [s.class, s] as const,
);

export const PLANET_KINDS_BY_ZONE = g.planetKindsByZone;
export const PLANET_SIZES = g.planetSizes;
export const GAS_GIANT_SIZES = g.gasGiantSizes;

export const EXTRA_LANE_CHANCE = g.extraLanes.chance;
export const EXTRA_LANE_MAX_DEGREE = g.extraLanes.maxDegree;
export const EXTRA_LANE_MAX_LENGTH = g.extraLanes.maxLength;
