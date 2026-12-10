import { visualSeed } from "./shaders";
import { type FleetId, type GameState, type PlanetId, type SystemId, atWar, designStats, findDesign } from "@game/sim";
import { useEffect, useLayoutEffect, useMemo, useRef } from "react";
import {
  colorOf,
  explored,
  fleetPosition,
  isExplored,
  knownColonies,
  knownFleets,
  routeTo,
  systemOwners,
} from "../game/knowledge";
import { PLAYER_ID } from "../game/player";
import { GameRenderer } from "./GameRenderer";
import { StarmapView } from "./StarmapView";
import { shipLook } from "./shipModels";
import { SystemView } from "./SystemView";

export type Mode = { kind: "map" } | { kind: "system"; systemId: SystemId };

interface Props {
  /** The game as generated: the galaxy never changes, so the 3D scenes are built from this. */
  world: GameState;
  /** The game as the player sees it now: owners, fleets, exploration. */
  game: GameState;
  mode: Mode;
  selectedSystem: SystemId | null;
  selectedPlanet: PlanetId | null;
  selectedFleet: FleetId | null;
  /** Systems where the player fought last turn. */
  battleSystems: ReadonlySet<SystemId>;
  autoRotate: boolean;
  /** A full screen (research, designer, colony, a battle) covers the map: stop drawing it. */
  paused: boolean;
  onSelectSystem(id: SystemId | null): void;
  onEnterSystem(id: SystemId): void;
  onSelectPlanet(id: PlanetId | null): void;
  onSelectFleet(id: FleetId): void;
  /** The selected planet is at this point of the window, in pixels. */
  onSelectedPlanetAt(point: { x: number; y: number } | null): void;
  /** Double-clicked a planet in a system: open its surface. */
  onOpenPlanet(id: PlanetId): void;
  /** The player pressed on or scrolled the cluster map. */
  onMapInteract(): void;
}

/**
 * Bridges React and the Three.js renderer. Views are created imperatively and
 * kept in refs; hover is handled here directly so mouse movement never causes
 * a React re-render.
 */
export function Viewport(props: Props) {
  const container = useRef<HTMLDivElement>(null);
  const renderer = useRef<GameRenderer | null>(null);
  const starmap = useRef<StarmapView | null>(null);
  const systemView = useRef<SystemView | null>(null);
  const latest = useRef(props);
  latest.current = props;

  useEffect(() => {
    const r = new GameRenderer(container.current!, {
      onHover(result) {
        starmap.current?.setHovered(result?.kind === "system" ? result.id : null);
        systemView.current?.setHovered(result?.kind === "planet" ? result.id : null);
      },
      onClick(result) {
        const p = latest.current;
        if (p.mode.kind === "system") {
          p.onSelectPlanet(result?.kind === "planet" ? result.id : null);
        } else if (result?.kind === "fleet") {
          const fleet = p.game.fleets.find((f) => f.id === result.id);
          if (fleet?.empireId === PLAYER_ID) p.onSelectFleet(fleet.id);
          else if (fleet) p.onSelectSystem(fleet.systemId);
        } else {
          p.onSelectSystem(result?.kind === "system" ? result.id : null);
        }
      },
      onInteract() {
        const p = latest.current;
        if (p.mode.kind === "map") p.onMapInteract();
      },
      onDoubleClick(result) {
        const p = latest.current;
        if (p.mode.kind === "map" && result?.kind === "system") p.onEnterSystem(result.id);
        else if (p.mode.kind === "system" && result?.kind === "planet") p.onOpenPlanet(result.id);
      },
    });
    renderer.current = r;
    return () => {
      r.dispose();
      renderer.current = null;
    };
  }, []);

  // One starmap per generated cluster.
  const { world, game } = props;
  useEffect(() => {
    const view = new StarmapView(world.galaxy, visualSeed(world.seed));
    starmap.current = view;
    // Development only: lets the browser console frame shots of the cluster.
    if (import.meta.env.DEV) (window as unknown as { __starmap: unknown }).__starmap = view;
    return () => {
      if (renderer.current) renderer.current.setView(null);
      view.dispose();
      starmap.current = null;
    };
  }, [world]);

  // One system view per entered system, rebuilt when what the player knows about it changes.
  const systemId = props.mode.kind === "system" ? props.mode.systemId : null;
  const systemKey = useMemo(() => {
    if (systemId === null) return "";
    const owners = knownColonies(game)
      .filter((c) => game.galaxy.planets[c.planetId]!.systemId === systemId)
      .map((c) => `${c.planetId}:${colorOf(game, c.empireId)}`);
    return `${systemId}|${isExplored(game, systemId)}|${owners.join(",")}`;
  }, [game, systemId]);
  useEffect(() => {
    if (systemId === null) return;
    const g = latest.current.game;
    const owners = new Map(
      knownColonies(g)
        .filter((c) => g.galaxy.planets[c.planetId]!.systemId === systemId)
        .map((c) => [c.planetId, colorOf(g, c.empireId)]),
    );
    const view = new SystemView(world.galaxy, systemId, owners, isExplored(g, systemId), visualSeed(world.seed));
    systemView.current = view;
    // Development only: lets the browser console frame shots of the system.
    if (import.meta.env.DEV) (window as unknown as { __system: unknown }).__system = view;
    renderer.current?.setView(view);
    return () => {
      if (renderer.current) renderer.current.setView(null);
      view.dispose();
      systemView.current = null;
    };
  }, [world, systemId, systemKey]);

  const { paused } = props;
  useEffect(() => {
    renderer.current?.setPaused(paused);
  }, [paused]);

  // Show the right view and push state into it.
  const { selectedSystem, selectedPlanet, selectedFleet, autoRotate } = props;
  useEffect(() => {
    renderer.current?.setView(systemId === null ? starmap.current : systemView.current);
  }, [world, systemId, systemKey]);

  useEffect(() => {
    starmap.current?.setOwners(systemOwners(game));
    starmap.current?.setExplored(explored(game));
  }, [world, game]);

  useEffect(() => {
    starmap.current?.setFleets(
      knownFleets(game).map((f) => ({
        id: f.id,
        color: colorOf(game, f.empireId),
        selected: f.id === selectedFleet,
        ...fleetPosition(game, f),
      })),
    );
    const fleet = selectedFleet === null ? undefined : game.fleets.find((f) => f.id === selectedFleet);
    const active = fleet && fleet.route.length > 0 ? { from: fleetPosition(game, fleet), systems: fleet.route } : null;
    const destination = fleet ? (fleet.route.at(-1) ?? fleet.systemId) : null;
    const plan =
      fleet && selectedSystem !== null && selectedSystem !== destination ? routeTo(game, fleet, selectedSystem) : null;
    const preview = fleet && plan ? { from: fleetPosition(game, fleet), systems: plan.route } : null;
    starmap.current?.setRoutes(active, preview);
  }, [world, game, selectedFleet, selectedSystem]);

  useEffect(() => {
    starmap.current?.setSelected(selectedSystem);
  }, [world, selectedSystem]);

  const { battleSystems } = props;
  useEffect(() => {
    starmap.current?.setAlerts(battleSystems);
  }, [world, battleSystems]);

  useEffect(() => {
    // Hold the cluster still while something is selected, so the panel and map agree.
    starmap.current?.setAutoRotate(autoRotate && selectedSystem === null && selectedFleet === null);
  }, [world, systemId, autoRotate, selectedSystem, selectedFleet]);

  useEffect(() => {
    systemView.current?.setSelected(selectedPlanet);
  }, [world, systemKey, selectedPlanet]);

  // Before the page paints, so the planet panel can move out of the planet's way without a flicker.
  useLayoutEffect(() => {
    const at = selectedPlanet === null ? null : systemView.current?.screenPoint(selectedPlanet);
    const rect = container.current!.getBoundingClientRect();
    latest.current.onSelectedPlanetAt(
      at ? { x: rect.left + ((at.x + 1) / 2) * rect.width, y: rect.top + ((1 - at.y) / 2) * rect.height } : null,
    );
  }, [systemKey, selectedPlanet]);

  useEffect(() => {
    if (systemId === null) return;
    systemView.current?.setFleets(
      knownFleets(game)
        .filter((f) => f.systemId === systemId && f.progress === 0)
        .map((f) => {
          const owner = game.empires.find((e) => e.id === f.empireId)!;
          let hp = 0;
          let damage = 0;
          const ships = f.ships.flatMap((s) => {
            const design = findDesign(owner, s.design);
            if (!design) return [];
            hp += designStats(design).hp;
            damage += s.damage;
            return [shipLook(design)];
          });
          return {
            id: f.id,
            name: f.name,
            color: colorOf(game, f.empireId),
            orbit: f.orbit,
            bound: f.bound,
            selected: f.id === selectedFleet,
            ships,
            health: hp > 0 ? 1 - damage / hp : 1,
            hostile: atWar(game, PLAYER_ID, f.empireId),
            mine: f.empireId === PLAYER_ID,
          };
        }),
    );
  }, [world, systemKey, systemId, game, selectedFleet]);

  return <div className="viewport" ref={container} />;
}
