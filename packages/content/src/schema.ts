import { z } from "zod";

/*
 * The game's vocabulary lives here. The sim derives its types from these
 * lists, so adding (say) a planet kind is a data change plus whatever rules
 * code wants to treat it specially.
 */

export const GALAXY_SIZE_IDS = ["small", "medium", "large"] as const;
export const STAR_CLASS_IDS = ["M", "K", "G", "F", "A", "B"] as const;
export const PLANET_KIND_IDS = [
  "terran",
  "ocean",
  "jungle",
  "arid",
  "desert",
  "tundra",
  "ice",
  "barren",
  "volcanic",
  "toxic",
  "gas",
] as const;
export const PLANET_SIZE_IDS = ["tiny", "small", "medium", "large", "huge"] as const;
export const ORBIT_ZONE_IDS = ["hot", "temperate", "cold"] as const;
export const RESOURCE_IDS = ["food", "industry", "research", "influence"] as const;
export const TERRAIN_IDS = ["plain", "fertile", "ore", "anomaly", "relic", "rough"] as const;

export type GalaxySize = (typeof GALAXY_SIZE_IDS)[number];
export type StarClass = (typeof STAR_CLASS_IDS)[number];
export type PlanetKind = (typeof PLANET_KIND_IDS)[number];
export type PlanetSize = (typeof PLANET_SIZE_IDS)[number];
export type OrbitZone = (typeof ORBIT_ZONE_IDS)[number];
export type ResourceId = (typeof RESOURCE_IDS)[number];
export type TerrainId = (typeof TERRAIN_IDS)[number];
/** Building ids are open-ended data; references are checked by `validateReferences`. */
export type BuildingId = string;

const int = () => z.number().int();
const posInt = () => z.number().int().positive();
const nonNegInt = () => z.number().int().nonnegative();

/** A weighted table: [[item, weight], ...]. Order matters for determinism. */
const weighted = <T extends z.ZodType>(item: T) => z.array(z.tuple([item, posInt()])).min(1);

/** A sparse bundle of resources, e.g. { food: 2 }. */
export const ResourceDeltaSchema = z.partialRecord(z.enum(RESOURCE_IDS), int());
export type ResourceDelta = z.infer<typeof ResourceDeltaSchema>;

export const GalaxyTablesSchema = z.object({
  sizes: z.record(
    z.enum(GALAXY_SIZE_IDS),
    z.object({ systems: posInt(), radius: posInt(), minSpacing: posInt(), maxEmpires: posInt() }),
  ),
  verticalFlattening: z.number().positive().max(1),
  maxOrbit: posInt(),
  starClasses: z
    .array(
      z.object({
        class: z.enum(STAR_CLASS_IDS),
        weight: posInt(),
        minPlanets: posInt(),
        maxPlanets: posInt(),
        temperate: z.tuple([posInt(), posInt()]),
      }),
    )
    .min(1),
  planetKindsByZone: z.record(z.enum(ORBIT_ZONE_IDS), weighted(z.enum(PLANET_KIND_IDS))),
  planetSizes: weighted(z.enum(PLANET_SIZE_IDS)),
  gasGiantSizes: weighted(z.enum(PLANET_SIZE_IDS)),
  extraLanes: z.object({
    chance: z.number().min(0).max(1),
    maxDegree: posInt(),
    maxLength: z.number().positive(),
  }),
});

export const TerrainSchema = z.object({
  name: z.string().min(1),
  description: z.string(),
  buildable: z.boolean(),
  /** Added to a building on this tile, for each resource that building already produces. */
  bonus: ResourceDeltaSchema,
});

export const SurfaceTablesSchema = z.object({
  /** Hex-grid radius by planet size: radius R has 3R(R+1)+1 tiles. */
  radiusBySize: z.record(z.enum(PLANET_SIZE_IDS), posInt()),
  /** Terrain mix by planet kind. Kinds missing here have no surface and can't be settled. */
  terrainByKind: z.partialRecord(z.enum(PLANET_KIND_IDS), weighted(z.enum(TERRAIN_IDS))),
});

export const BuildingSchema = z.object({
  name: z.string().min(1),
  description: z.string(),
  /** Industry needed to build it. */
  cost: nonNegInt(),
  /** Population needed to staff it. Unstaffed buildings produce nothing. */
  workers: nonNegInt(),
  housing: nonNegInt(),
  output: ResourceDeltaSchema,
  /** Bonus this building gets for each adjacent building of the given kind. */
  adjacency: z.array(z.object({ neighbor: z.string(), bonus: ResourceDeltaSchema })),
  /** Players can queue it. The colony core is placed at founding instead. */
  buildable: z.boolean(),
  /** Workers fill lower numbers first. */
  staffingPriority: int(),
});
export type Building = z.infer<typeof BuildingSchema>;

export const ColonyRulesSchema = z.object({
  foodPerPop: posInt(),
  /** Food needed to grow by one = growthBase + growthPerPop × population. */
  growthBase: nonNegInt(),
  growthPerPop: nonNegInt(),
  /** Population never starves below this. */
  minPopulation: posInt(),
  startingPopulation: posInt(),
  /** The building every colony is founded with, on the centre tile. */
  coreBuilding: z.string(),
  /** Extra buildings a homeworld starts with, by axial hex offset from the centre. */
  homeworldLayout: z.array(z.object({ building: z.string(), q: int(), r: int() })),
});

export const ContentSchema = z.object({
  galaxy: GalaxyTablesSchema,
  terrain: z.record(z.enum(TERRAIN_IDS), TerrainSchema),
  surfaces: SurfaceTablesSchema,
  buildings: z.record(z.string(), BuildingSchema),
  colony: ColonyRulesSchema,
});
export type Content = z.infer<typeof ContentSchema>;

/** Cross-reference and sanity checks Zod's shape checks can't express. Returns problems found. */
export function validateReferences(c: Content): string[] {
  const problems: string[] = [];
  const buildingIds = new Set(Object.keys(c.buildings));
  const ref = (where: string, id: string) => {
    if (!buildingIds.has(id)) problems.push(`${where}: unknown building "${id}"`);
  };

  for (const [id, b] of Object.entries(c.buildings)) {
    b.adjacency.forEach((a, i) => ref(`buildings.${id}.adjacency[${i}]`, a.neighbor));
    if (!b.buildable && id !== c.colony.coreBuilding) {
      problems.push(`buildings.${id}: not buildable and not the core building, so unreachable`);
    }
  }

  ref("colony.coreBuilding", c.colony.coreBuilding);
  const core = c.buildings[c.colony.coreBuilding];
  if (core?.buildable) problems.push("colony.coreBuilding must not be buildable");

  const offsets = new Set<string>();
  for (const [i, s] of c.colony.homeworldLayout.entries()) {
    ref(`colony.homeworldLayout[${i}]`, s.building);
    const key = `${s.q},${s.r}`;
    if (key === "0,0") problems.push(`colony.homeworldLayout[${i}]: the centre tile is reserved for the core`);
    if (offsets.has(key)) problems.push(`colony.homeworldLayout[${i}]: duplicate offset ${key}`);
    offsets.add(key);
  }

  const startWorkers = c.colony.homeworldLayout.reduce((n, s) => n + (c.buildings[s.building]?.workers ?? 0), 0);
  if (startWorkers > c.colony.startingPopulation) {
    problems.push(`colony: homeworld needs ${startWorkers} workers but starts with ${c.colony.startingPopulation} population`);
  }

  for (const s of c.galaxy.starClasses) {
    if (s.minPlanets > s.maxPlanets) problems.push(`galaxy.starClasses.${s.class}: minPlanets > maxPlanets`);
    if (s.maxPlanets > c.galaxy.maxOrbit) problems.push(`galaxy.starClasses.${s.class}: more planets than orbits`);
    if (s.temperate[0] > s.temperate[1]) problems.push(`galaxy.starClasses.${s.class}: temperate band is reversed`);
  }
  const classes = new Set(c.galaxy.starClasses.map((s) => s.class));
  if (classes.size !== c.galaxy.starClasses.length) problems.push("galaxy.starClasses: duplicate class");

  if (!c.surfaces.terrainByKind.terran) problems.push("surfaces.terrainByKind: homeworlds are terran, so terran needs a surface");

  return problems;
}
