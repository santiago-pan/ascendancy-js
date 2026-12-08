import type { GameState, PlanetId, SystemId } from "@game/sim";
import { useEffect, useRef } from "react";
import { GameRenderer } from "./GameRenderer";
import { empireColor } from "./palette";
import { StarmapView } from "./StarmapView";
import { SystemView } from "./SystemView";

export type Mode = { kind: "map" } | { kind: "system"; systemId: SystemId };

interface Props {
  game: GameState;
  mode: Mode;
  selectedSystem: SystemId | null;
  selectedPlanet: PlanetId | null;
  autoRotate: boolean;
  onSelectSystem(id: SystemId | null): void;
  onEnterSystem(id: SystemId): void;
  onSelectPlanet(id: PlanetId | null): void;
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
        if (p.mode.kind === "map") p.onSelectSystem(result?.kind === "system" ? result.id : null);
        else p.onSelectPlanet(result?.kind === "planet" ? result.id : null);
      },
      onDoubleClick(result) {
        const p = latest.current;
        if (p.mode.kind === "map" && result?.kind === "system") p.onEnterSystem(result.id);
      },
    });
    renderer.current = r;
    return () => {
      r.dispose();
      renderer.current = null;
    };
  }, []);

  // One starmap per game.
  const { game } = props;
  useEffect(() => {
    const homes = game.empires.map((e, i) => ({ systemId: e.homeSystemId, color: empireColor(i) }));
    const view = new StarmapView(game.galaxy, homes);
    starmap.current = view;
    return () => {
      if (renderer.current) renderer.current.setView(null);
      view.dispose();
      starmap.current = null;
    };
  }, [game]);

  // One system view per entered system.
  const systemId = props.mode.kind === "system" ? props.mode.systemId : null;
  useEffect(() => {
    if (systemId === null) return;
    const homes = new Map(game.empires.map((e, i) => [e.homePlanetId, empireColor(i)]));
    const view = new SystemView(game.galaxy, systemId, homes);
    systemView.current = view;
    return () => {
      if (renderer.current) renderer.current.setView(null);
      view.dispose();
      systemView.current = null;
    };
  }, [game, systemId]);

  // Show the right view and push selection state into it.
  const { selectedSystem, selectedPlanet, autoRotate } = props;
  useEffect(() => {
    renderer.current?.setView(systemId === null ? starmap.current : systemView.current);
  }, [game, systemId]);

  useEffect(() => {
    starmap.current?.setSelected(selectedSystem);
  }, [game, selectedSystem]);

  useEffect(() => {
    // Hold the cluster still while a system is selected, so the panel and map agree.
    starmap.current?.setAutoRotate(autoRotate && selectedSystem === null);
  }, [game, systemId, autoRotate, selectedSystem]);

  useEffect(() => {
    systemView.current?.setSelected(selectedPlanet);
  }, [game, systemId, selectedPlanet]);

  return <div className="viewport" ref={container} />;
}
