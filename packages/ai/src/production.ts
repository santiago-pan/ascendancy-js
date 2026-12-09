import { type BuildingId, CONTENT, RESOURCE_IDS, type ResourceId } from "@game/content";
import {
  type Colony,
  type Resources,
  MAX_QUEUE_LENGTH,
  buildingAvailable,
  colonyYield,
  commandRoom,
  designStats,
  empireModifiers,
  findDesign,
  hasShipyard,
  isTerrainBuildable,
  neighbourIndexes,
  placementGain,
  type SystemId,
  VICTORY_BUILDINGS,
  isVictoryBuilding,
} from "@game/sim";
import { type Ai, issue, myColonies, myFleets, systemOf } from "./context";
import { type Role, bestDesign, roleOf } from "./designs";
import { dangerousSystems } from "./fleets";
import { pathAvoiding } from "./map";
import { threatLevel } from "./military";

/** How many ships of a role the empire wants, counting those it has and has queued. */
export interface ShipDemand {
  role: Role;
  total: number;
  /** Build before anything else in the queue. */
  urgent: boolean;
  /** Build at the shipyard nearest this system, rather than the most productive one. */
  near?: SystemId;
}

/** Buildings that raise how many ships the empire can field. */
const COMMAND_BUILDINGS = Object.entries(CONTENT.buildings)
  .filter(([id, b]) => (b.command ?? 0) > 0 && id !== CONTENT.ships.shipyardBuilding)
  .map(([id]) => id);
const commandPerCost = (id: BuildingId) => (CONTENT.buildings[id]!.command ?? 0) / (CONTENT.buildings[id]!.cost + 30);

/** At most this many items per colony queue, so ships and buildings take turns. */
const QUEUE_DEPTH = 2;

function count(ai: Ai, building: BuildingId, colony: Colony): number {
  const built = colony.tiles.filter((t) => t.building === building).length;
  return built + colony.queue.filter((q) => q.kind === "building" && q.building === building).length;
}

/** Empty, buildable tiles with nothing queued on them. */
function freeTiles(ai: Ai, colony: Colony): number[] {
  const mods = empireModifiers(ai.empire);
  const queued = new Set(colony.queue.flatMap((q) => (q.kind === "building" ? [q.tile] : [])));
  const out: number[] = [];
  colony.tiles.forEach((t, i) => {
    if (t.building === null && !queued.has(i) && isTerrainBuildable(t.terrain, mods)) out.push(i);
  });
  return out;
}

/** What a tile is worth to a producing building, so buildings that produce nothing can stay off the good ones. */
function tileWorth(ai: Ai, colony: Colony, index: number): number {
  const bonus = CONTENT.terrain[colony.tiles[index]!.terrain].bonus;
  let worth = RESOURCE_IDS.reduce((sum, k) => sum + (bonus[k] ?? 0) * ai.weights[k], 0);
  for (const n of neighbourIndexes(colony.radius)[index]!) if (colony.tiles[n]!.building === CONTENT.colony.coreBuilding) worth += 1;
  return worth;
}

function plainestTile(ai: Ai, colony: Colony, tiles: number[]): number {
  return tiles.reduce((best, i) => (tileWorth(ai, colony, i) < tileWorth(ai, colony, best) ? i : best));
}

/** The best producing building and tile, valuing each resource by these weights. */
function bestProducer(ai: Ai, colony: Colony, tiles: number[], weights: Record<ResourceId, number>) {
  const mods = empireModifiers(ai.empire);
  let best: { building: BuildingId; tile: number; score: number } | null = null;
  for (const [id, def] of Object.entries(CONTENT.buildings)) {
    if (def.workers === 0 || !buildingAvailable(id, ai.empire.research.known)) continue;
    if (!RESOURCE_IDS.some((k) => (def.output[k] ?? 0) > 0 && weights[k] > 0)) continue;
    for (const tile of tiles) {
      const gain: Resources = placementGain(colony, tile, id, mods);
      const value = RESOURCE_IDS.reduce((sum, k) => sum + gain[k] * weights[k], 0);
      const score = value / (def.cost + 30);
      if (!best || score > best.score) best = { building: id, tile, score };
    }
  }
  return best;
}

function bestHousing(ai: Ai): BuildingId | null {
  const mods = empireModifiers(ai.empire);
  let best: { id: BuildingId; score: number } | null = null;
  for (const [id, def] of Object.entries(CONTENT.buildings)) {
    const housing = def.housing + (mods.housing.get(id) ?? 0);
    if (housing === 0 || def.workers > 0 || !buildingAvailable(id, ai.empire.research.known)) continue;
    const score = housing / (def.cost + 20);
    if (!best || score > best.score) best = { id, score };
  }
  return best?.id ?? null;
}

/**
 * What a colony should build next. In order: a shipyard where the empire wants
 * one, defences where enemies are near, food when it can't grow, housing when
 * it's full, and otherwise the most valuable producer for this empire.
 */
function chooseBuilding(
  ai: Ai,
  colony: Colony,
  wantYard: boolean,
  wantCommand = false,
): { building: BuildingId; tile: number } | null {
  const tiles = freeTiles(ai, colony);
  if (tiles.length === 0) return null;
  const known = ai.empire.research.known;
  const can = (id: BuildingId) => buildingAvailable(id, known);
  const plain = (building: BuildingId) => ({ building, tile: plainestTile(ai, colony, tiles) });

  // A shipyard where the empire wants one, or on a big colony about to run out of room (else its industry goes to waste).
  const yardId = CONTENT.ships.shipyardBuilding;
  const filling = tiles.length <= 2 && colony.population >= 4;
  if ((wantYard || filling) && can(yardId) && count(ai, yardId, colony) === 0) return plain(yardId);

  // A navy at its limit needs dry docks or fleet command before it can grow.
  if (wantCommand) {
    const best = COMMAND_BUILDINGS.filter((id) => can(id) && count(ai, id, colony) === 0).sort(
      (a, b) => commandPerCost(b) - commandPerCost(a),
    )[0];
    if (best) return plain(best);
    // Nothing better yet: another shipyard adds room too.
    if (can(yardId) && count(ai, yardId, colony) === 0) return plain(yardId);
  }

  const threat = threatLevel(ai, colony);
  if (threat >= 1 && can("barracks") && count(ai, "barracks", colony) === 0) return plain("barracks");
  if (can("battery") && count(ai, "battery", colony) < threat) return plain("battery");
  if (threat >= 2 && can("shield_grid") && count(ai, "shield_grid", colony) === 0 && count(ai, "battery", colony) >= 2) {
    return plain("shield_grid");
  }
  if (threat >= 2 && can("planetary_shield") && count(ai, "planetary_shield", colony) === 0) return plain("planetary_shield");
  if (threat >= 3 && can("defense_platform") && count(ai, "defense_platform", colony) < threat - 2) return plain("defense_platform");
  if (threat >= 3 && can("citadel") && count(ai, "citadel", colony) === 0) return plain("citadel");

  const y = colonyYield(colony, empireModifiers(ai.empire));
  const room = y.housing - colony.population;
  const openJobs = y.jobs - y.employed;
  const w = ai.weights;
  const foodOnly = { food: 1, industry: 0, research: 0, influence: 0 };

  const unemployed = colony.population - y.employed;
  const wantFood = y.netFood < 1 || (room > 0 && y.netFood < 2) || (openJobs >= 2 && y.netFood < 2 + colony.population / 2);
  if (wantFood && unemployed === 0) {
    const food = bestProducer(ai, colony, tiles, foodOnly);
    if (food) return food;
  }
  // People out of work need jobs before anyone needs more room.
  const housing = bestHousing(ai);
  if (housing && unemployed === 0 && (room <= 1 || openJobs >= 2)) return plain(housing);

  // Food matters while the colony is short of it, and hardly at all once it has plenty to grow on.
  const foodNeed = y.netFood < 1 ? 3 : y.netFood < 3 ? 1.5 : y.netFood < 3 + colony.population / 3 ? 0.6 : 0.1;
  const producer = bestProducer(ai, colony, tiles, { ...w, food: w.food * foodNeed });
  return producer ? { building: producer.building, tile: producer.tile } : null;
}

/**
 * Fill colony queues: urgent ships first, then one building per colony, then
 * the other ships wanted, at the shipyards with the most industry.
 */
export function planProduction(ai: Ai, demands: ShipDemand[]): void {
  const colonies = myColonies(ai);
  const mods = empireModifiers(ai.empire);
  const industry = new Map(colonies.map((c) => [c.planetId, colonyYield(c, mods).total.industry]));
  const gateSite = planGate(ai, colonies, industry);

  // Ships the empire has and has queued, by role.
  const have = new Map<Role, number>();
  const tally = (designId: number) => {
    const d = findDesign(ai.empire, designId);
    const role = d ? roleOf(designStats(d)) : null;
    if (role) have.set(role, (have.get(role) ?? 0) + 1);
  };
  for (const f of myFleets(ai)) for (const s of f.ships) tally(s.design);
  for (const c of colonies) for (const q of c.queue) if (q.kind === "ship") tally(q.design);

  const wanted = demands
    .map((d) => ({ ...d, missing: d.total - (have.get(d.role) ?? 0) }))
    .filter((d) => d.missing > 0 && bestDesign(ai, d.role));
  wanted.sort((a, b) => Number(b.urgent) - Number(a.urgent));

  const yards = colonies
    .filter((c) => hasShipyard(c) && c !== gateSite)
    .sort((a, b) => industry.get(b.planetId)! - industry.get(a.planetId)! || a.planetId - b.planetId);
  const open = (c: Colony) => c.queue.length < Math.min(QUEUE_DEPTH, MAX_QUEUE_LENGTH);

  // Ships for the front are built where they can reach it without passing enemy guns, if anywhere can.
  const danger = dangerousSystems(ai);
  const reachable = new Map<SystemId, boolean>();
  const canReach = (c: Colony, to: SystemId) => {
    const from = systemOf(ai, c);
    const key = from * 100_000 + to;
    if (!reachable.has(key)) reachable.set(key, pathAvoiding(ai.state.galaxy, from, to, danger) !== null);
    return reachable.get(key)!;
  };

  const queueShips = (urgentOnly: boolean) => {
    for (const d of wanted) {
      if (urgentOnly && !d.urgent) continue;
      while (d.missing > 0) {
        let free = yards.filter((c) => open(c) && !c.queue.some((q) => q.kind === "ship"));
        const near = d.near;
        if (near !== undefined && free.some((c) => canReach(c, near))) free = free.filter((c) => canReach(c, near));
        if (free.length === 0) break;
        const yard =
          near === undefined
            ? free[0]!
            : free.reduce((best, c) => (ai.distances(near)[systemOf(ai, c)]! < ai.distances(near)[systemOf(ai, best)]! ? c : best));
        if (!issue(ai, { type: "QueueShip", planetId: yard.planetId, design: bestDesign(ai, d.role)!.id })) return;
        d.missing--;
      }
    }
  };

  queueShips(true);

  // Ships still wanted but no room for them: one colony raises the limit, unless one already is.
  const raising = colonies.some((c) => c.queue.some((q) => q.kind === "building" && COMMAND_BUILDINGS.includes(q.building)));
  let wantCommand = !raising && wanted.some((d) => d.missing > 0) && commandRoom(ai.state, ai.empire.id) <= 0;

  // One shipyard to start, and another for every few colonies, at the biggest colonies without one.
  const yardsWanted = 1 + Math.floor(colonies.length / CONTENT.ai.planning.shipyardColonies);
  const yardCount = colonies.filter((c) => hasShipyard(c) || count(ai, CONTENT.ships.shipyardBuilding, c) > 0).length;
  // The front line gets a shipyard of its own, so warships and troops are built where they're needed.
  const front = demands.find((d) => d.near !== undefined)?.near;
  const frontSite = colonies.find(
    (c) => systemOf(ai, c) === front && c.population >= 3 && !colonies.some((o) => systemOf(ai, o) === front && hasShipyard(o)),
  );
  const yardSite = colonies
    .filter((c) => !hasShipyard(c) && (c.planetId === ai.empire.homePlanetId || c.population >= 4))
    .sort(
      (a, b) =>
        Number(b.planetId === ai.empire.homePlanetId) - Number(a.planetId === ai.empire.homePlanetId) ||
        b.population - a.population ||
        a.planetId - b.planetId,
    )[0];

  for (const c of colonies) {
    if (c === gateSite || !open(c) || c.queue.some((q) => q.kind === "building")) continue;
    const choice = chooseBuilding(ai, c, (yardCount < yardsWanted && c === yardSite) || c === frontSite, wantCommand);
    if (choice && issue(ai, { type: "QueueBuilding", planetId: c.planetId, building: choice.building, tile: choice.tile })) {
      if (COMMAND_BUILDINGS.includes(choice.building)) wantCommand = false;
    }
  }

  queueShips(false);
}

/**
 * The keystone gate wins the game, so once it can be raised the colony with
 * the most industry starts on it and builds nothing else. Returns that colony.
 */
function planGate(ai: Ai, colonies: Colony[], industry: Map<number, number>): Colony | undefined {
  const isGate = (b: BuildingId | null) => b !== null && isVictoryBuilding(b);
  const underway = colonies.find((c) => c.queue.some((q) => q.kind === "building" && isGate(q.building)));
  if (underway) return underway;
  if (colonies.some((c) => c.tiles.some((t) => isGate(t.building)))) return undefined;
  const gate = VICTORY_BUILDINGS.find((b) => buildingAvailable(b, ai.empire.research.known));
  if (!gate) return undefined;
  const sites = [...colonies].sort((a, b) => industry.get(b.planetId)! - industry.get(a.planetId)! || a.planetId - b.planetId);
  for (const c of sites) {
    const tile = freeTiles(ai, c)[0];
    if (tile === undefined) continue;
    if (issue(ai, { type: "QueueBuilding", planetId: c.planetId, building: gate, tile })) {
      ai.notes.gate = c.planetId;
      return c;
    }
  }
  return undefined;
}
