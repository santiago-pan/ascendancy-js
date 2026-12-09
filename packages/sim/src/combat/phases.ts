import { CONTENT } from "@game/content";
import { designStats } from "../ships/design";
import { findDesign, fleetStats, isStationary, removeFleet } from "../ships/fleet";
import { atWar, hasAbility } from "../diplomacy/relations";
import { findColony, findEmpire } from "../state";
import { cloneData } from "../hash";
import type { Phase } from "../turn";
import { type Combatant, type OrderSource, battleLikely, fight } from "./battle";
import { colonyDefense, garrison } from "./defense";
import { colonyGuns, designGuns } from "./guns";
import { BattleOrdersNeeded } from "./pending";
import { hostileArmedFleets } from "./presence";

/**
 * Combat: wherever hostile empires meet and someone is armed, they fight.
 * Fleets on a lane don't take part. Destroyed ships are removed; colonies
 * can't be destroyed, but one whose defences are knocked out is open to
 * invasion this turn. Afterwards ships repair: fully at their own colonies,
 * a little elsewhere.
 *
 * Empires whose batch carries battle plans command their own side: each round
 * comes from the plan, and a round the plan doesn't cover yet stops the turn
 * with BattleOrdersNeeded. Everyone else fights with the built-in tactics.
 */
export const combatPhase: Phase = (draft, ctx) => {
  const rules = CONTENT.combat;
  const active = (empireId: string) => {
    const e = findEmpire(draft, empireId);
    return !!e && !e.eliminated;
  };

  const systems = new Set<number>();
  for (const f of draft.fleets) if (f.progress === 0 && active(f.empireId)) systems.add(f.systemId);
  for (const c of draft.colonies) if (active(c.empireId)) systems.add(draft.galaxy.planets[c.planetId]!.systemId);

  for (const systemId of [...systems].sort((a, b) => a - b)) {
    const combatants: Combatant[] = [];
    for (const fleet of draft.fleets) {
      if (fleet.systemId !== systemId || fleet.progress !== 0 || !active(fleet.empireId)) continue;
      const owner = findEmpire(draft, fleet.empireId)!;
      for (const ship of fleet.ships) {
        const design = findDesign(owner, ship.design)!;
        const s = designStats(design);
        combatants.push({
          key: `s${ship.id}`,
          empireId: fleet.empireId,
          kind: "ship",
          name: `${design.name} · ${fleet.name}`,
          hull: design.hull,
          guns: designGuns(design),
          shield: s.shield,
          maxHp: s.hp,
          hp: s.hp - ship.damage,
        });
      }
    }
    for (const colony of draft.colonies) {
      if (draft.galaxy.planets[colony.planetId]!.systemId !== systemId || !active(colony.empireId)) continue;
      const d = colonyDefense(colony);
      if (d.structure === 0) continue;
      combatants.push({
        key: `p${colony.planetId}`,
        empireId: colony.empireId,
        kind: "colony",
        name: draft.galaxy.planets[colony.planetId]!.name,
        hull: null,
        guns: colonyGuns(colony),
        shield: d.shield,
        maxHp: d.structure,
        hp: d.structure,
      });
    }
    const hostile = (a: string, b: string) => atWar(draft, a, b);
    if (!battleLikely(combatants, hostile)) continue;

    // Only those at war with someone here take part; bystanders sit it out.
    const fighting = combatants.filter((c) => combatants.some((o) => hostile(c.empireId, o.empireId)));
    const orders: OrderSource = (empireId, snapshot) => {
      const plans = ctx.battlePlans.get(empireId);
      if (!plans) return "auto";
      const plan = plans[String(systemId)];
      if (plan === "auto") return "auto";
      const round = plan?.[snapshot.round];
      if (round) return round;
      const earlier = ctx.events.flatMap((e) => (e.type === "Battle" && e.empireId === empireId ? [e.report] : []));
      throw new BattleOrdersNeeded({ empireId, systemId, ...snapshot, report: cloneData(snapshot.report) }, earlier);
    };
    const report = fight(systemId, fighting, ctx.rng, rules, hostile, orders);
    for (const c of fighting) {
      if (c.kind === "colony") {
        if (c.hp === 0) ctx.suppressed.add(Number(c.key.slice(1)));
        continue;
      }
      const id = Number(c.key.slice(1));
      const fleet = draft.fleets.find((f) => f.ships.some((s) => s.id === id))!;
      if (c.hp === 0) fleet.ships = fleet.ships.filter((s) => s.id !== id);
      else fleet.ships.find((s) => s.id === id)!.damage = c.maxHp - c.hp;
    }
    for (const f of [...draft.fleets]) if (f.ships.length === 0) removeFleet(draft, f.id);
    for (const empireId of report.empires) ctx.events.push({ type: "Battle", empireId, systemId, report });
  }

  // Repairs.
  for (const fleet of draft.fleets) {
    const home =
      fleet.progress === 0 &&
      draft.colonies.some(
        (c) => c.empireId === fleet.empireId && draft.galaxy.planets[c.planetId]!.systemId === fleet.systemId,
      );
    const living = hasAbility(findEmpire(draft, fleet.empireId)!, "livingShips");
    for (const ship of fleet.ships) {
      if (ship.damage > 0) ship.damage = home || living ? 0 : Math.max(0, ship.damage - rules.fieldRepair);
    }
  }
};

/**
 * Invasion: fleets ordered to storm a colony of an empire they're at war with
 * land their troops, if the colony's guns are silent (unless they're boarders)
 * and no enemy warships guard the system. More
 * troops than the garrison takes the colony. The troop ships are used up
 * either way. An empire left with no colonies and no fleets is eliminated.
 */
export const invasionPhase: Phase = (draft, ctx) => {
  for (const fleet of [...draft.fleets]) {
    if (fleet.invade === null) continue;
    const planetId = fleet.invade;
    fleet.invade = null;
    const planet = draft.galaxy.planets[planetId]!;
    const colony = findColony(draft, planetId);
    const empire = findEmpire(draft, fleet.empireId);
    if (!empire || empire.eliminated || !draft.fleets.includes(fleet)) continue;

    const fail = (reason: string) =>
      ctx.events.push({ type: "InvasionAborted", empireId: fleet.empireId, fleetId: fleet.id, planetId, reason });
    const stats = fleetStats(empire, fleet);
    if (!isStationary(fleet) || fleet.systemId !== planet.systemId || fleet.orbit !== planetId || stats.troops === 0) {
      fail("the fleet can't reach the planet");
      continue;
    }
    if (!colony || !atWar(draft, fleet.empireId, colony.empireId)) {
      fail("there's no enemy colony there");
      continue;
    }
    // Boarders land under fire; everyone else needs the guns silenced first.
    const gunsActive =
      colonyDefense(colony).attack > 0 && !ctx.suppressed.has(planetId) && !hasAbility(empire, "boarding");
    if (gunsActive || hostileArmedFleets(draft, fleet.empireId, fleet.systemId)) {
      fail("its defences are still active");
      continue;
    }

    const defender = colony.empireId;
    const troops = stats.troops;
    const defenders = garrison(colony);
    const landed = new Set(stats.troopShips.map((s) => s.id));
    fleet.ships = fleet.ships.filter((s) => !landed.has(s.id));
    if (fleet.ships.length === 0) removeFleet(draft, fleet.id);
    const success = troops > defenders;
    if (success) {
      colony.empireId = fleet.empireId;
      colony.queue = [];
      colony.progress = 0;
    }
    for (const empireId of [fleet.empireId, defender]) {
      ctx.events.push({
        type: "Invasion",
        empireId,
        planetId,
        attacker: fleet.empireId,
        defender,
        troops,
        garrison: defenders,
        success,
      });
    }
  }

  for (const empire of draft.empires) {
    if (empire.eliminated) continue;
    const has = draft.colonies.some((c) => c.empireId === empire.id) || draft.fleets.some((f) => f.empireId === empire.id);
    if (!has) {
      empire.eliminated = true;
      ctx.events.push({ type: "EmpireEliminated", empireId: empire.id });
    }
  }
};
