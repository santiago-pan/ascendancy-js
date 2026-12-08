import {
  type Command,
  type FleetId,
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
import { FleetPanel } from "./ui/FleetPanel";
import { ShipDesigner } from "./ui/ships/ShipDesigner";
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
  const [selectedFleet, setSelectedFleet] = useState<FleetId | null>(null);
  const [techOpen, setTechOpen] = useState(false);
  const [designerOpen, setDesignerOpen] = useState(false);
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
    setSelectedFleet(null);
    setTechOpen(false);
    setDesignerOpen(false);
  }, [config, world]);

  // A fleet that's gone (settled, merged away) can't stay selected.
  useEffect(() => {
    if (selectedFleet !== null && !view.fleets.some((f) => f.id === selectedFleet)) setSelectedFleet(null);
  }, [view, selectedFleet]);

  const selectFleet = useCallback((id: FleetId | null) => {
    setSelectedFleet(id);
    if (id !== null) {
      // A newly selected fleet starts without a destination in mind.
      setSelectedSystem(null);
      setMode({ kind: "map" });
      setSelectedPlanet(null);
      setColonyPlanet(null);
      setTechOpen(false);
      setDesignerOpen(false);
    }
  }, []);

  const openOverlay = useCallback((which: "tech" | "designer" | null) => {
    setTechOpen(which === "tech");
    setDesignerOpen(which === "designer");
  }, []);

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
      setDesignerOpen(false);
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
      if (e.target instanceof HTMLTextAreaElement) return;
      const overlay = techOpen || designerOpen;
      if (e.key === "Escape") {
        if (overlay) openOverlay(null);
        else if (colonyPlanet !== null) setColonyPlanet(null);
        else if (mode.kind === "system") backToMap();
        else if (selectedFleet !== null) setSelectedFleet(null);
        else setSelectedSystem(null);
      } else if (e.key === "Enter" && mode.kind === "map" && selectedSystem !== null && colonyPlanet === null && !overlay) {
        enterSystem(selectedSystem);
      } else if (e.key === "r" || e.key === "R") {
        openOverlay(techOpen ? null : "tech");
      } else if (e.key === "d" || e.key === "D") {
        openOverlay(designerOpen ? null : "designer");
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [mode, selectedSystem, selectedFleet, colonyPlanet, techOpen, designerOpen, enterSystem, backToMap, openOverlay]);

  const overlayOpen = techOpen || designerOpen;

  return (
    <div className="app">
      <Viewport
        world={world}
        game={view}
        mode={mode}
        selectedSystem={selectedSystem}
        selectedPlanet={selectedPlanet}
        selectedFleet={selectedFleet}
        autoRotate={autoRotate}
        onSelectSystem={setSelectedSystem}
        onEnterSystem={enterSystem}
        onSelectPlanet={setSelectedPlanet}
        onSelectFleet={selectFleet}
      />

      {mode.kind === "map" ? (
        <>
          <TopBar config={config} onConfig={setConfig} autoRotate={autoRotate} onAutoRotate={setAutoRotate} />
          <EmpireLegend
            game={view}
            selectedFleet={selectedFleet}
            onSelectSystem={setSelectedSystem}
            onSelectFleet={selectFleet}
            onOpenColony={openColony}
          />
          {selectedFleet !== null ? (
            <FleetPanel
              game={view}
              fleetId={selectedFleet}
              target={selectedSystem}
              onCommand={issue}
              onSelectFleet={selectFleet}
              onSelectSystem={setSelectedSystem}
              onEnterSystem={(id) => {
                setSelectedFleet(null);
                enterSystem(id);
              }}
            />
          ) : (
            selectedSystem !== null && (
              <SystemPanel
                game={view}
                systemId={selectedSystem}
                onSelectSystem={setSelectedSystem}
                onEnter={enterSystem}
                onSelectFleet={selectFleet}
                onClose={() => setSelectedSystem(null)}
              />
            )
          )}
          <div className="hint">
            {selectedFleet !== null
              ? "Click a star to plot a course · Esc to deselect the fleet"
              : "Drag to rotate · Scroll to zoom · Right-drag to pan · Double-click a star to enter"}
          </div>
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
            onCommand={issue}
          />
          <div className="hint">Drag to rotate · Scroll to zoom · Click a planet for details · Esc to return</div>
        </>
      )}

      {techOpen && <TechScreen game={view} onCommand={issue} onClose={() => setTechOpen(false)} />}
      {designerOpen && <ShipDesigner game={view} onCommand={issue} onClose={() => setDesignerOpen(false)} />}

      {colonyPlanet !== null && !overlayOpen && (
        <ColonyScreen game={view} planetId={colonyPlanet} onCommand={issue} onClose={() => setColonyPlanet(null)} />
      )}

      {report && colonyPlanet === null && !overlayOpen && (
        <EventLog
          game={view}
          turn={report.turn}
          events={report.events}
          onOpenColony={openColony}
          onOpenResearch={() => openOverlay("tech")}
          onSelectFleet={selectFleet}
          onSelectSystem={(id) => {
            backToMap();
            setSelectedSystem(id);
          }}
          onClose={() => setReport(null)}
        />
      )}

      <TurnBar
        game={view}
        pendingCount={pending.length}
        onUndo={() => setPending((p) => p.slice(0, -1))}
        onEndTurn={endTurn}
        onOpenResearch={() => openOverlay(techOpen ? null : "tech")}
        onOpenDesigner={() => openOverlay(designerOpen ? null : "designer")}
      />
    </div>
  );
}
