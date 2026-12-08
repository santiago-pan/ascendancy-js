import { CONTENT } from "@game/content";
import { empireModifiers, findEmpire } from "../state";
import { isTerrainBuildable } from "../tech/modifiers";
import type { Phase } from "../turn";
import { building, colonyYield } from "./yield";

/**
 * Production: each colony works its buildings. Research and influence go to the
 * empire; industry goes into the colony's own construction queue. The yields
 * are kept on the turn context so growth uses the same numbers.
 */
export const productionPhase: Phase = (draft, ctx) => {
  for (const colony of draft.colonies) {
    const empire = findEmpire(draft, colony.empireId);
    if (!empire || empire.eliminated) continue;

    const mods = empireModifiers(empire);
    const y = colonyYield(colony, mods);
    ctx.colonyYields.set(colony.planetId, y);
    empire.stockpile.research += y.total.research;
    empire.stockpile.influence += y.total.influence;

    colony.progress += y.total.industry;
    while (colony.queue.length > 0) {
      const head = colony.queue[0]!;
      const tile = colony.tiles[head.tile];
      if (!tile || tile.building !== null || !isTerrainBuildable(tile.terrain, mods)) {
        colony.queue.shift();
        ctx.events.push({
          type: "BuildingCancelled",
          empireId: colony.empireId,
          planetId: colony.planetId,
          building: head.building,
          tile: head.tile,
        });
        continue;
      }
      const cost = building(head.building).cost;
      if (colony.progress < cost) break;
      colony.progress -= cost;
      tile.building = head.building;
      colony.queue.shift();
      ctx.events.push({
        type: "BuildingCompleted",
        empireId: colony.empireId,
        planetId: colony.planetId,
        building: head.building,
        tile: head.tile,
      });
    }
    // Industry with nothing to build is lost (shipbuilding arrives in M5).
    if (colony.queue.length === 0) colony.progress = 0;
  }
};

/**
 * Growth: surplus food is saved towards the next population point, up to the
 * housing cap. A deficit empties the store and then costs a population point.
 */
export const growthPhase: Phase = (draft, ctx) => {
  const rules = CONTENT.colony;
  for (const colony of draft.colonies) {
    const y = ctx.colonyYields.get(colony.planetId);
    if (!y) continue;

    colony.foodStore += y.netFood;
    if (colony.foodStore < 0) {
      colony.foodStore = 0;
      if (colony.population > rules.minPopulation) {
        colony.population -= 1;
        ctx.events.push({
          type: "ColonyStarved",
          empireId: colony.empireId,
          planetId: colony.planetId,
          population: colony.population,
        });
      }
    } else if (colony.foodStore >= y.growthCost) {
      if (colony.population < y.housing) {
        colony.foodStore -= y.growthCost;
        colony.population += 1;
        ctx.events.push({
          type: "ColonyGrew",
          empireId: colony.empireId,
          planetId: colony.planetId,
          population: colony.population,
        });
      } else {
        // Out of housing: the store stays full rather than growing without bound.
        colony.foodStore = y.growthCost;
      }
    }
  }
};
