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
export const TECH_BRANCH_IDS = ["biology", "engineering", "physics", "society"] as const;
export const PART_CATEGORY_IDS = ["hull", "drive", "weapon", "shield", "armor", "special"] as const;

export type GalaxySize = (typeof GALAXY_SIZE_IDS)[number];
export type StarClass = (typeof STAR_CLASS_IDS)[number];
export type PlanetKind = (typeof PLANET_KIND_IDS)[number];
export type PlanetSize = (typeof PLANET_SIZE_IDS)[number];
export type OrbitZone = (typeof ORBIT_ZONE_IDS)[number];
export type ResourceId = (typeof RESOURCE_IDS)[number];
export type TerrainId = (typeof TERRAIN_IDS)[number];
export type TechBranch = (typeof TECH_BRANCH_IDS)[number];
export type PartCategory = (typeof PART_CATEGORY_IDS)[number];
export type TechId = string;
export type PartId = string;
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
  /** Kinds with a surface that only a species with the right ability can settle. */
  restrictedKinds: z.array(z.enum(PLANET_KIND_IDS)),
});

/** What a building adds to its colony's defence in battle and against invasion. */
export const DefenseSchema = z.object({
  attack: nonNegInt(),
  shield: nonNegInt(),
  structure: nonNegInt(),
  /** Ground troops added to the colony's garrison. */
  troops: nonNegInt(),
});
export type Defense = z.infer<typeof DefenseSchema>;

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
  defense: DefenseSchema.optional(),
  /** Ships the empire can field thanks to this building. */
  command: nonNegInt().optional(),
  /** At most this many on one colony. */
  maxPerColony: posInt().optional(),
  /** Completing it wins the game. An empire may only build one. */
  victory: z.boolean().optional(),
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

/** Empire-wide effects a tech grants once researched. */
export const ModifierSchema = z.discriminatedUnion("type", [
  /** Added to a building's base output everywhere in the empire. */
  z.object({ type: z.literal("buildingOutput"), building: z.string(), bonus: ResourceDeltaSchema }),
  /** Extra housing from every building of this kind. */
  z.object({ type: z.literal("buildingHousing"), building: z.string(), housing: posInt() }),
  /** A terrain that couldn't be built on now can. */
  z.object({ type: z.literal("terrainBuildable"), terrain: z.enum(TERRAIN_IDS) }),
]);
export type Modifier = z.infer<typeof ModifierSchema>;

export const TechSchema = z.object({
  name: z.string().min(1),
  description: z.string(),
  branch: z.enum(TECH_BRANCH_IDS),
  tier: z.number().int().min(1).max(5),
  /** Research points to complete. */
  cost: posInt(),
  prereqs: z.array(z.string()),
  unlocks: z.object({ buildings: z.array(z.string()), parts: z.array(z.string()) }),
  effects: z.array(ModifierSchema),
});
export type Tech = z.infer<typeof TechSchema>;

const partBase = {
  name: z.string().min(1),
  description: z.string(),
  /** Industry to build one, as part of a ship. */
  cost: nonNegInt(),
};

export const SHIP_ABILITY_IDS = ["colonize", "sensor", "troops"] as const;
export type ShipAbility = (typeof SHIP_ABILITY_IDS)[number];

/** Ship components. A design is one hull plus up to `slots` other parts. */
export const PartSchema = z.discriminatedUnion("category", [
  z.object({
    ...partBase,
    category: z.literal("hull"),
    /** How many other parts fit. */
    slots: posInt(),
    /** Ship speed is total drive thrust divided by mass. */
    mass: posInt(),
    /** Hit points before any armor. */
    structure: posInt(),
  }),
  z.object({ ...partBase, category: z.literal("drive"), /** Lane distance per turn, per unit of hull mass. */ thrust: posInt() }),
  z.object({
    ...partBase,
    category: z.literal("weapon"),
    /** Damage of a hit, before shields. */
    attack: posInt(),
    /** Chance to hit, from 0 to 1; the combat rules' default if left out. */
    accuracy: z.number().min(0).max(1).optional(),
    /** Points of the target's shield it ignores. */
    pierce: nonNegInt().optional(),
    /** Points of shield each hit strips from the target for the rest of the battle. */
    drain: nonNegInt().optional(),
  }),
  z.object({ ...partBase, category: z.literal("shield"), shield: posInt() }),
  z.object({ ...partBase, category: z.literal("armor"), armor: posInt() }),
  z.object({
    ...partBase,
    category: z.literal("special"),
    ability: z.enum(SHIP_ABILITY_IDS),
    /** Strength of the ability: sensor range in jumps, troops carried. */
    amount: posInt(),
  }),
]);
export type Part = z.infer<typeof PartSchema>;
export type HullPart = Extract<Part, { category: "hull" }>;

export const ShipRulesSchema = z.object({
  /** Colonies need this building to build ships. */
  shipyardBuilding: z.string(),
  maxDesigns: posInt(),
  /** Ships an empire can field before counting the buildings that add command. */
  baseCommand: nonNegInt(),
  /** Every empire starts with these designs... */
  startingDesigns: z.array(z.object({ name: z.string().min(1), hull: z.string(), parts: z.array(z.string()) })).min(1),
  /** ...and one ship of each of these (indexes into startingDesigns) at home. */
  startingShips: z.array(nonNegInt()),
});
export type ShipRules = z.infer<typeof ShipRulesSchema>;

export const CombatRulesSchema = z.object({
  /** A battle ends after this many rounds even if both sides still stand. */
  maxRounds: posInt(),
  /** Every hit does at least this much, however strong the shield. */
  minDamage: nonNegInt(),
  /** Chance to hit for colony guns, and weapons that don't give their own. */
  accuracy: z.number().min(0).max(1),
  /** Guns firing at an evading ship hit this much less often (a multiplier on their accuracy). */
  evadeFactor: z.number().min(0).max(1),
  /** Each point of population adds this many troops to a colony's garrison. */
  troopsPerPop: nonNegInt(),
  /** Hit points ships regain per turn away from their own colonies. At one they're fully repaired. */
  fieldRepair: nonNegInt(),
});
export type CombatRules = z.infer<typeof CombatRulesSchema>;

const positive = () => z.number().positive();

export const TREATY_IDS = ["peace", "trade", "research", "alliance"] as const;
export type TreatyId = (typeof TREATY_IDS)[number];

export const AiPersonalitySchema = z.object({
  name: z.string().min(1),
  description: z.string(),
  /** How much the AI values a point of each resource when choosing buildings. */
  weights: z.record(z.enum(RESOURCE_IDS), positive()),
  /** How much it favours each tech branch. */
  branches: z.record(z.enum(TECH_BRANCH_IDS), positive()),
  /** Scales how many colony ships it keeps building. */
  expansion: positive(),
  /** Scales the warships it keeps in peacetime. */
  military: z.number().nonnegative(),
  /** It attacks when its fleet is this many times stronger than the target's defence. */
  aggression: z.number().min(1),
  /** Scouts it keeps while there's space left to explore. */
  scouts: nonNegInt(),
  /** Added to its attitude towards others when it weighs treaties and war: high is trusting, low is hostile. */
  trust: z.number(),
});
export type AiPersonality = z.infer<typeof AiPersonalitySchema>;

export const AiRulesSchema = z.object({
  personalities: z.record(z.string(), AiPersonalitySchema),
  /** Extra value for techs the AI should reach early, whatever its personality. */
  techPriorities: z.record(z.string(), z.number().nonnegative()),
  planning: z.object({
    /** Colony ships in flight or in a queue at once. */
    maxSettlers: posInt(),
    /** Lane jumps from its own colonies it will send a colony ship. */
    settleRange: posInt(),
    /** One shipyard per this many colonies (plus the first). */
    shipyardColonies: posInt(),
    /** Troops sent per defending troop, at least. */
    landerMargin: z.number().min(1),
  }),
  /** Attitude (plus the personality's trust) needed for each diplomatic move. */
  diplomacy: z.object({
    propose: z.record(z.enum(TREATY_IDS), z.number()),
    accept: z.record(z.enum(TREATY_IDS), z.number()),
    /** Declares war on a neutral it feels this badly about, when strong enough. */
    declareWar: z.number(),
    /** Breaks a peace treaty only below this. */
    breakPeace: z.number(),
    /** Turns a peace holds before it will consider breaking it. */
    truce: nonNegInt(),
    /** Added to how it feels about an empire raising a keystone gate. */
    ascensionThreat: int(),
    /** Cancels trade, research and alliance below this. */
    cancel: z.number(),
    /** Lane jumps from its colonies to an empire's for a war to be worth fighting. */
    warReach: posInt(),
    /** Wants peace when its strength against the enemy's falls below this. */
    sueForPeace: positive(),
  }),
});
export type AiRules = z.infer<typeof AiRulesSchema>;

/** The rule each species bends. Implemented in the sim; see `hasAbility`. */
export const SPECIES_ABILITY_IDS = [
  "buildRough",
  "chartedCluster",
  "settleGas",
  "boarding",
  "phaseDrives",
  "envoys",
  "livingShips",
  "mindLink",
] as const;
export type SpeciesAbility = (typeof SPECIES_ABILITY_IDS)[number];
export type SpeciesId = string;

export const SpeciesSchema = z.object({
  name: z.string().min(1),
  description: z.string(),
  ability: z.enum(SPECIES_ABILITY_IDS),
  /** The ability in a sentence, for the player. */
  abilityText: z.string().min(1),
  /** The AI personality an empire of this species plays with. */
  personality: z.string(),
});
export type Species = z.infer<typeof SpeciesSchema>;


export const DiplomacyRulesSchema = z.object({
  /** Influence the proposer pays to offer each treaty. */
  treatyCost: z.record(z.enum(TREATY_IDS), nonNegInt()),
  /** Percent more industry at every colony per trade partner... */
  tradeIndustry: nonNegInt(),
  /** ...up to this percent in all. */
  tradeCap: nonNegInt(),
  /** Percent of a research partner's research income each side gains. */
  researchShare: nonNegInt(),
  attitude: z.object({
    /** Attitude runs from -limit to +limit. */
    limit: posInt(),
    /** Each turn nothing else moves it, attitude eases this much back towards zero. */
    drift: nonNegInt(),
    /** Per turn while their colonies sit within borderRange jumps of yours. */
    border: int(),
    borderRange: posInt(),
    /** Per turn for each treaty in force. */
    treaty: int(),
    /** Per turn at war. */
    war: int(),
    /** Once per turn they fight you. */
    attacked: int(),
    /** Per colony they take from you. */
    captured: int(),
    /** When they declare war while you have a treaty. */
    betrayed: int(),
    /** Everyone else who has met them, when they do. */
    witnessBetrayal: int(),
    /** Influence gifted per point of attitude gained. */
    influencePerPoint: posInt(),
    /** What everyone thinks of a species with the envoys ability, from first contact. */
    envoys: int(),
  }),
});
export type DiplomacyRules = z.infer<typeof DiplomacyRulesSchema>;

export const VictoryRulesSchema = z.object({
  /** Points per unit of each, for the score that decides a game at its turn limit. */
  score: z.object({ population: nonNegInt(), colony: nonNegInt(), tech: nonNegInt() }),
  /** Turn limits a game can be set up with (besides none). */
  turnLimits: z.array(posInt()),
});

export const DIFFICULTY_IDS = ["fair", "advantaged", "hostile"] as const;
export type DifficultyId = (typeof DIFFICULTY_IDS)[number];

export const DifficultySchema = z.object({
  name: z.string().min(1),
  description: z.string(),
  /** Percent more industry and research for computer empires. */
  output: nonNegInt(),
  /** Computer empires' starting attitude towards human ones. */
  wariness: int(),
});

export const EventEffectSchema = z.discriminatedUnion("kind", [
  /** Add to (or, negative, take from) one colony's construction progress. */
  z.object({ kind: z.literal("progress"), amount: int() }),
  /** Change one colony's population, never below the minimum. */
  z.object({ kind: z.literal("population"), amount: int() }),
  /** Add to the empire's stockpile. */
  z.object({ kind: z.literal("stockpile"), resource: z.enum(["research", "influence"]), amount: posInt() }),
  /** Explore this many unexplored systems, nearest first. */
  z.object({ kind: z.literal("explore"), amount: posInt() }),
  /** Damage every ship in one fleet away from home, never destroying any. */
  z.object({ kind: z.literal("fleetDamage"), amount: posInt() }),
  /** Change every contact's attitude towards the empire. */
  z.object({ kind: z.literal("attitude"), amount: int() }),
]);
export type EventEffect = z.infer<typeof EventEffectSchema>;

export const RandomEventSchema = z.object({
  name: z.string().min(1),
  /** Shown to the player; {planet}, {system}, {fleet} and {amount} are filled in. */
  text: z.string().min(1),
  weight: posInt(),
  effect: EventEffectSchema,
});

export const EventRulesSchema = z.object({
  /** Percent chance each empire has of an event each turn. */
  chance: nonNegInt(),
  /** No events before this turn. */
  minTurn: nonNegInt(),
  events: z.record(z.string(), RandomEventSchema),
});

export const ContentSchema = z.object({
  galaxy: GalaxyTablesSchema,
  terrain: z.record(z.enum(TERRAIN_IDS), TerrainSchema),
  surfaces: SurfaceTablesSchema,
  buildings: z.record(z.string(), BuildingSchema),
  colony: ColonyRulesSchema,
  techs: z.record(z.string(), TechSchema),
  parts: z.record(z.string(), PartSchema),
  ships: ShipRulesSchema,
  combat: CombatRulesSchema,
  ai: AiRulesSchema,
  species: z.record(z.string(), SpeciesSchema),
  diplomacy: DiplomacyRulesSchema,
  victory: VictoryRulesSchema,
  difficulty: z.record(z.enum(DIFFICULTY_IDS), DifficultySchema),
  events: EventRulesSchema,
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

  problems.push(...validateTechs(c));
  problems.push(...validateShips(c));
  if (Object.keys(c.ai.personalities).length === 0) problems.push("ai.personalities: there must be at least one");
  if (Object.keys(c.species).length === 0) problems.push("species: there must be at least one");
  for (const [id, s] of Object.entries(c.species)) {
    if (!c.ai.personalities[s.personality]) problems.push(`species.${id}: unknown AI personality "${s.personality}"`);
  }
  for (const kind of c.surfaces.restrictedKinds) {
    if (!c.surfaces.terrainByKind[kind]) problems.push(`surfaces.restrictedKinds: "${kind}" has no surface to settle`);
  }
  for (const id of Object.keys(c.ai.techPriorities)) {
    if (!c.techs[id]) problems.push(`ai.techPriorities: unknown tech "${id}"`);
  }
  return problems;
}

function validateTechs(c: Content): string[] {
  const problems: string[] = [];
  const techIds = new Set(Object.keys(c.techs));
  const unlockedBy = new Map<string, string>();

  for (const [id, t] of Object.entries(c.techs)) {
    for (const p of t.prereqs) {
      const pre = c.techs[p];
      if (!pre) problems.push(`techs.${id}: unknown prereq "${p}"`);
      else if (pre.tier >= t.tier) problems.push(`techs.${id}: prereq "${p}" is not in an earlier tier`);
    }
    if (new Set(t.prereqs).size !== t.prereqs.length) problems.push(`techs.${id}: duplicate prereq`);

    for (const b of t.unlocks.buildings) {
      const def = c.buildings[b];
      if (!def) problems.push(`techs.${id}: unlocks unknown building "${b}"`);
      else if (!def.buildable) problems.push(`techs.${id}: unlocks "${b}", which can't be built`);
      const key = `building:${b}`;
      if (unlockedBy.has(key)) problems.push(`techs.${id}: "${b}" is already unlocked by "${unlockedBy.get(key)}"`);
      unlockedBy.set(key, id);
    }
    for (const p of t.unlocks.parts) {
      if (!c.parts[p]) problems.push(`techs.${id}: unlocks unknown part "${p}"`);
      const key = `part:${p}`;
      if (unlockedBy.has(key)) problems.push(`techs.${id}: "${p}" is already unlocked by "${unlockedBy.get(key)}"`);
      unlockedBy.set(key, id);
    }
    for (const e of t.effects) {
      if ((e.type === "buildingOutput" || e.type === "buildingHousing") && !c.buildings[e.building]) {
        problems.push(`techs.${id}: effect on unknown building "${e.building}"`);
      }
      if (e.type === "terrainBuildable" && c.terrain[e.terrain].buildable) {
        problems.push(`techs.${id}: terrain "${e.terrain}" is already buildable`);
      }
    }
    if (t.unlocks.buildings.length + t.unlocks.parts.length + t.effects.length === 0) {
      problems.push(`techs.${id}: does nothing`);
    }
  }

  // The prereq graph must be acyclic. (Earlier-tier prereqs already imply it; this guards the tier rule itself.)
  const state = new Map<string, "visiting" | "done">();
  const visit = (id: string, path: string[]): void => {
    if (state.get(id) === "done" || !techIds.has(id)) return;
    if (state.get(id) === "visiting") {
      problems.push(`techs: prerequisite cycle ${[...path, id].join(" → ")}`);
      return;
    }
    state.set(id, "visiting");
    for (const p of c.techs[id]!.prereqs) visit(p, [...path, id]);
    state.set(id, "done");
  };
  for (const id of techIds) visit(id, []);

  return problems;
}

function validateShips(c: Content): string[] {
  const problems: string[] = [];
  const rules = c.ships;
  if (!c.buildings[rules.shipyardBuilding]) problems.push(`ships.shipyardBuilding: unknown building "${rules.shipyardBuilding}"`);
  if (!Object.values(c.parts).some((p) => p.category === "hull")) problems.push("parts: there must be at least one hull");

  const unlocked = new Set(Object.values(c.techs).flatMap((t) => t.unlocks.parts));
  rules.startingDesigns.forEach((d, i) => {
    const where = `ships.startingDesigns[${i}]`;
    const hull = c.parts[d.hull];
    if (!hull || hull.category !== "hull") problems.push(`${where}: "${d.hull}" is not a hull`);
    else if (d.parts.length > hull.slots) problems.push(`${where}: ${d.parts.length} parts on a ${hull.slots}-slot hull`);
    for (const p of [d.hull, ...d.parts]) {
      const part = c.parts[p];
      if (!part) problems.push(`${where}: unknown part "${p}"`);
      else if (p !== d.hull && part.category === "hull") problems.push(`${where}: "${p}" is a hull, not a component`);
      if (unlocked.has(p)) problems.push(`${where}: "${p}" needs a tech, so it can't be in a starting design`);
    }
  });
  rules.startingShips.forEach((n, i) => {
    if (n >= rules.startingDesigns.length) problems.push(`ships.startingShips[${i}]: no starting design ${n}`);
  });
  if (rules.startingDesigns.length > rules.maxDesigns) problems.push("ships: more starting designs than maxDesigns");
  // A victory building must be reachable: buildable, and unlocked by a tech.
  const unlockedBuildings = new Set(Object.values(c.techs).flatMap((t) => t.unlocks.buildings));
  for (const [id, b] of Object.entries(c.buildings)) {
    if (!b.victory) continue;
    if (!b.buildable) problems.push(`buildings.${id}: a victory building must be buildable`);
    if (!unlockedBuildings.has(id)) problems.push(`buildings.${id}: no tech unlocks this victory building`);
  }

  return problems;
}
