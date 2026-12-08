import {
  type Command,
  type GameState,
  type PlanetId,
  type SystemId,
  type TurnEvent,
  applyOrders,
  createGame,
  resolveTurn,
} from "@game/sim";
import { useCallback, useEffect, useMemo, useState } from "react";
import { PLAYER_ID } from "./game/player";
import { type GameConfig, defaultConfig, readHash, toSetup, writeHash } from "./game/setup";
import { type Mode, Viewport } from "./render/Viewport";
import { ColonyScreen } from "./ui/colony/ColonyScreen";
import { EmpireLegend } from "./ui/EmpireLegend";
import { EventLog } from "./ui/EventLog";
import { SystemHeader, SystemInterior } from "./ui/SystemInterior";
import { SystemPanel } from "./ui/SystemPanel";
import { TechScreen } from "./ui/tech/TechScreen";
import { TopBar } from "./ui/TopBar";
import { TurnBar } from "./ui/TurnBar";

export function App() {
  const [config, setConfig] = useState<GameConfig>(() => readHash(location.hash) ?? defaultConfig());
  /** The game as generated. The galaxy and homes never change in play, so the 3D views key off this. */
  const world: GameState = useMemo(() => createGame(toSetup(config)), [config]);

  const [game, setGame] = useState<GameState>(world);
  /** Orders the player has given this turn. They take effect when the turn ends. */
  const [pending, setPending] = useState<Command[]>([]);
  const [report, setReport] = useState<{ turn: number; events: TurnEvent[] } | null>(null);

  /** What the player sees: the committed game with this turn's orders applied. */
  const view = useMemo(
    () => (pending.length === 0 ? game : applyOrders(game, [{ empireId: PLAYER_ID, commands: pending }]).state),
    [game, pending],
  );

  const [mode, setMode] = useState<Mode>({ kind: "map" });
  const [selectedSystem, setSelectedSystem] = useState<SystemId | null>(null);
  const [selectedPlanet, setSelectedPlanet] = useState<PlanetId | null>(null);
  const [colonyPlanet, setColonyPlanet] = useState<PlanetId | null>(null);
  const [techOpen, setTechOpen] = useState(false);
  const [autoRotate, setAutoRotate] = useState(true);

  // A new cluster resets everything and is written to the URL so it can be shared or reloaded.
  useEffect(() => {
    history.replaceState(null, "", writeHash(config));
    setGame(world);
    setPending([]);
    setReport(null);
    setMode({ kind: "map" });
    setSelectedSystem(null);
    setSelectedPlanet(null);
    setColonyPlanet(null);
    setTechOpen(false);
  }, [config, world]);

  const enterSystem = useCallback((id: SystemId, planet: PlanetId | null = null) => {
    setSelectedSystem(id);
    setSelectedPlanet(planet);
    setMode({ kind: "system", systemId: id });
  }, []);

  const backToMap = useCallback(() => {
    setMode({ kind: "map" });
    setSelectedPlanet(null);
  }, []);

  const openColony = useCallback(
    (planetId: PlanetId) => {
      const systemId = game.galaxy.planets[planetId]!.systemId;
      enterSystem(systemId, planetId);
      setTechOpen(false);
      setColonyPlanet(planetId);
    },
    [game, enterSystem],
  );

  const issue = useCallback((command: Command) => setPending((p) => [...p, command]), []);

  const endTurn = useCallback(() => {
    const result = resolveTurn(game, [{ empireId: PLAYER_ID, commands: pending }]);
    setGame(result.state);
    setPending([]);
    setReport({ turn: game.turn, events: result.events.filter((e) => e.empireId === PLAYER_ID) });
  }, [game, pending]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) return;
      if (e.key === "Escape") {
        if (techOpen) setTechOpen(false);
        else if (colonyPlanet !== null) setColonyPlanet(null);
        else if (mode.kind === "system") backToMap();
        else setSelectedSystem(null);
      } else if (e.key === "Enter" && mode.kind === "map" && selectedSystem !== null && colonyPlanet === null && !techOpen) {
        enterSystem(selectedSystem);
      } else if (e.key === "r" || e.key === "R") {
        setTechOpen((open) => !open);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [mode, selectedSystem, colonyPlanet, techOpen, enterSystem, backToMap]);

  return (
    <div className="app">
      <Viewport
        game={world}
        mode={mode}
        selectedSystem={selectedSystem}
        selectedPlanet={selectedPlanet}
        autoRotate={autoRotate}
        onSelectSystem={setSelectedSystem}
        onEnterSystem={enterSystem}
        onSelectPlanet={setSelectedPlanet}
      />

      {mode.kind === "map" ? (
        <>
          <TopBar config={config} onConfig={setConfig} autoRotate={autoRotate} onAutoRotate={setAutoRotate} />
          <EmpireLegend game={view} onSelectSystem={setSelectedSystem} onOpenColony={openColony} />
          {selectedSystem !== null && (
            <SystemPanel
              game={view}
              systemId={selectedSystem}
              onSelectSystem={setSelectedSystem}
              onEnter={enterSystem}
              onClose={() => setSelectedSystem(null)}
            />
          )}
          <div className="hint">Drag to rotate · Scroll to zoom · Right-drag to pan · Double-click a star to enter</div>
        </>
      ) : (
        <>
          <SystemHeader game={view} systemId={mode.systemId} onBack={backToMap} />
          <SystemInterior
            game={view}
            systemId={mode.systemId}
            selectedPlanet={selectedPlanet}
            onSelectPlanet={setSelectedPlanet}
            onOpenColony={setColonyPlanet}
          />
          <div className="hint">Drag to rotate · Scroll to zoom · Click a planet for details · Esc to return</div>
        </>
      )}

      {techOpen && <TechScreen game={view} onCommand={issue} onClose={() => setTechOpen(false)} />}

      {colonyPlanet !== null && !techOpen && (
        <ColonyScreen game={view} planetId={colonyPlanet} onCommand={issue} onClose={() => setColonyPlanet(null)} />
      )}

      {report && colonyPlanet === null && !techOpen && (
        <EventLog
          game={view}
          turn={report.turn}
          events={report.events}
          onOpenColony={openColony}
          onOpenResearch={() => setTechOpen(true)}
          onClose={() => setReport(null)}
        />
      )}

      <TurnBar
        game={view}
        pendingCount={pending.length}
        onUndo={() => setPending((p) => p.slice(0, -1))}
        onEndTurn={endTurn}
        onOpenResearch={() => setTechOpen((open) => !open)}
      />
    </div>
  );
}
