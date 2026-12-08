import { type GameState, type PlanetId, type SystemId, createGame } from "@game/sim";
import { useCallback, useEffect, useMemo, useState } from "react";
import { type GameConfig, defaultConfig, readHash, toSetup, writeHash } from "./game/setup";
import { type Mode, Viewport } from "./render/Viewport";
import { EmpireLegend } from "./ui/EmpireLegend";
import { SystemHeader, SystemInterior } from "./ui/SystemInterior";
import { SystemPanel } from "./ui/SystemPanel";
import { TopBar } from "./ui/TopBar";

export function App() {
  const [config, setConfig] = useState<GameConfig>(() => readHash(location.hash) ?? defaultConfig());
  const game: GameState = useMemo(() => createGame(toSetup(config)), [config]);
  const [mode, setMode] = useState<Mode>({ kind: "map" });
  const [selectedSystem, setSelectedSystem] = useState<SystemId | null>(null);
  const [selectedPlanet, setSelectedPlanet] = useState<PlanetId | null>(null);
  const [autoRotate, setAutoRotate] = useState(true);

  // A new cluster resets everything and is written to the URL so it can be shared or reloaded.
  useEffect(() => {
    history.replaceState(null, "", writeHash(config));
    setMode({ kind: "map" });
    setSelectedSystem(null);
    setSelectedPlanet(null);
  }, [config]);

  const enterSystem = useCallback((id: SystemId, planet: PlanetId | null = null) => {
    setSelectedSystem(id);
    setSelectedPlanet(planet);
    setMode({ kind: "system", systemId: id });
  }, []);

  const backToMap = useCallback(() => {
    setMode({ kind: "map" });
    setSelectedPlanet(null);
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) return;
      if (e.key === "Escape") {
        if (mode.kind === "system") backToMap();
        else setSelectedSystem(null);
      } else if (e.key === "Enter" && mode.kind === "map" && selectedSystem !== null) {
        enterSystem(selectedSystem);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [mode, selectedSystem, enterSystem, backToMap]);

  return (
    <div className="app">
      <Viewport
        game={game}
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
          <EmpireLegend game={game} onSelectSystem={setSelectedSystem} />
          {selectedSystem !== null && (
            <SystemPanel
              game={game}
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
          <SystemHeader game={game} systemId={mode.systemId} onBack={backToMap} />
          <SystemInterior
            game={game}
            systemId={mode.systemId}
            selectedPlanet={selectedPlanet}
            onSelectPlanet={setSelectedPlanet}
          />
          <div className="hint">Drag to rotate · Scroll to zoom · Click a planet for details · Esc to return</div>
        </>
      )}
    </div>
  );
}
