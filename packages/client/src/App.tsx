import { planTurn } from "@game/ai";
import {
  type BattlePlan,
  type BattleReport,
  type Command,
  type CommandBatch,
  type PendingBattle,
  type RoundOrders,
  type TurnResult,
  type TurnStep,
  type FleetId,
  type GameState,
  type PlanetId,
  type SystemId,
  type TurnEvent,
  applyOrders,
  createGame,
  stepTurn,
} from "@game/sim";
import { CONTENT } from "@game/content";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { musicMood, turnCue } from "./audio/cues";
import { installSound, sound } from "./audio/sound";
import { PLAYER_ID } from "./game/player";
import { runCheat } from "./game/cheats";
import { AUTOSAVE, readSave, writeSave } from "./game/saves";
import { reducedMotion, useSettings } from "./game/settings";
import { type GameConfig, defaultConfig, randomSeed, readHash, toSetup, writeHash } from "./game/setup";
import type { CoachContext } from "./game/tutorial";
import { setEmpirePalette } from "./render/palette";
import { type Mode, Viewport } from "./render/Viewport";
import { Coach } from "./ui/Coach";
import { ColonyScreen } from "./ui/colony/ColonyScreen";
import { EmpireLegend } from "./ui/EmpireLegend";
import { EventLog } from "./ui/EventLog";
import { BattleScreen } from "./ui/battle/BattleScreen";
import { DiplomacyScreen } from "./ui/diplomacy/DiplomacyScreen";
import { FleetPanel } from "./ui/FleetPanel";
import { CheatConsole } from "./ui/game/CheatConsole";
import { HelpDialog } from "./ui/game/HelpDialog";
import { SaveDialog } from "./ui/game/SaveDialog";
import { SettingsDialog } from "./ui/game/SettingsDialog";
import { SetupScreen } from "./ui/game/SetupScreen";
import { VictoryScreen } from "./ui/game/VictoryScreen";
import { ShipDesigner } from "./ui/ships/ShipDesigner";
import { SystemHeader, SystemInterior } from "./ui/SystemInterior";
import { SystemPanel } from "./ui/SystemPanel";
import { TechScreen } from "./ui/tech/TechScreen";
import { TitleScreen } from "./ui/title/TitleScreen";
import { TopBar } from "./ui/TopBar";
import { TurnBar } from "./ui/TurnBar";

interface Session {
  /** Unique per game started or loaded, so the game view starts afresh. */
  id: number;
  config: GameConfig;
  /** The game as started or loaded. The galaxy and homes never change in play, so the 3D views key off this. */
  start: GameState;
}

let sessions = 0;
const newSession = (config: GameConfig, start: GameState = createGame(toSetup(config))): Session => ({
  id: ++sessions,
  config,
  start,
});

export function App() {
  const settings = useSettings();
  // Views built from here on pick up the chosen empire colours; the viewport is rebuilt when they change.
  setEmpirePalette(settings.palette);
  const reduce = reducedMotion(settings);
  useEffect(() => installSound(), []);
  useEffect(() => {
    document.documentElement.classList.toggle("reduce-motion", reduce);
  }, [reduce]);
  // A shared link starts its game straight away; otherwise the player sets one up first.
  const [session, setSession] = useState<Session | null>(() => {
    const config = readHash(location.hash);
    return config ? newSession(config) : null;
  });
  const [setupOpen, setSetupOpen] = useState(false);
  const [savesOpen, setSavesOpen] = useState(false);
  const [victorySeen, setVictorySeen] = useState(false);
  /** Before a game: the title, or setting up a new game. */
  const [front, setFront] = useState<"title" | "setup">("title");
  const [frontSettings, setFrontSettings] = useState(false);
  if (session === null) {
    const begin = (s: Session) => {
      setSession(s);
      setSavesOpen(false);
      setSetupOpen(false);
    };
    return (
      <div className="app">
        {front === "title" ? (
          <TitleScreen
            onContinue={() => {
              try {
                const { state, meta } = readSave(AUTOSAVE);
                begin(newSession(meta.config, state));
              } catch {
                setSavesOpen(true);
              }
            }}
            onNewGame={() => setFront("setup")}
            onLoad={() => setSavesOpen(true)}
            onSettings={() => setFrontSettings(true)}
          />
        ) : (
          <SetupScreen
            initial={defaultConfig()}
            onStart={(config) => begin(newSession(config))}
            onLoad={() => setSavesOpen(true)}
            onCancel={() => setFront("title")}
            cancelLabel="Title"
          />
        )}
        {savesOpen && (
          <SaveDialog current={null} onLoad={(state, config) => begin(newSession(config, state))} onClose={() => setSavesOpen(false)} />
        )}
        {frontSettings && <SettingsDialog onClose={() => setFrontSettings(false)} />}
      </div>
    );
  }
  return (
    <Game
      key={session.id}
      session={session}
      setupOpen={setupOpen}
      savesOpen={savesOpen}
      victorySeen={victorySeen}
      onSetupOpen={setSetupOpen}
      onSavesOpen={setSavesOpen}
      onVictorySeen={setVictorySeen}
      onSession={(s) => {
        setSession(s);
        setSetupOpen(false);
        setSavesOpen(false);
        setVictorySeen(false);
      }}
    />
  );
}

interface GameProps {
  session: Session;
  setupOpen: boolean;
  savesOpen: boolean;
  victorySeen: boolean;
  onSetupOpen(open: boolean): void;
  onSavesOpen(open: boolean): void;
  onVictorySeen(seen: boolean): void;
  onSession(session: Session): void;
}

function Game({ session, setupOpen, savesOpen, victorySeen, onSetupOpen, onSavesOpen, onVictorySeen, onSession }: GameProps) {
  const { config, start: world } = session;

  const [game, setGame] = useState<GameState>(world);
  /** Orders the player has given this turn. They take effect when the turn ends. */
  const [pending, setPending] = useState<Command[]>([]);
  /** Takes back the last order given this cycle. */
  const undo = useCallback(() => setPending((p) => p.slice(0, -1)), []);
  const [report, setReport] = useState<{ turn: number; events: TurnEvent[] } | null>(null);

  /** What the player sees: the committed game with this turn's orders applied. */
  const view = useMemo(
    () => (pending.length === 0 ? game : applyOrders(game, [{ empireId: PLAYER_ID, commands: pending }]).state),
    [game, pending],
  );

  const [mode, setMode] = useState<Mode>({ kind: "map" });
  const [selectedSystem, setSelectedSystem] = useState<SystemId | null>(null);
  const [selectedPlanet, setSelectedPlanet] = useState<PlanetId | null>(null);
  const [selectedPlanetAt, setSelectedPlanetAt] = useState<{ x: number; y: number } | null>(null);
  const [colonyPlanet, setColonyPlanet] = useState<PlanetId | null>(null);
  const [selectedFleet, setSelectedFleet] = useState<FleetId | null>(null);
  const [techOpen, setTechOpen] = useState(false);
  const [designerOpen, setDesignerOpen] = useState(false);
  const [diplomacyOpen, setDiplomacyOpen] = useState(false);
  const [battle, setBattle] = useState<BattleReport | null>(null);
  /** A battle the player is fighting while the turn resolves. */
  const [fight, setFight] = useState<LiveBattle | null>(null);
  // The cluster turns slowly when a game opens, until the player first takes hold of the map.
  const [autoRotate, setAutoRotate] = useState(true);
  const stopRotating = useCallback(() => setAutoRotate(false), []);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [cheatsOpen, setCheatsOpen] = useState(false);
  const settings = useSettings();
  const reduce = reducedMotion(settings);

  // The score turns tense while the player is at war.
  useEffect(() => sound.setMood(musicMood(game, PLAYER_ID)), [game]);

  // Each game remounts this component, so state starts fresh; the URL holds its setup so it can be shared.
  useEffect(() => {
    history.replaceState(null, "", writeHash(config));
  }, [config]);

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
      setDiplomacyOpen(false);
    }
  }, []);

  const openOverlay = useCallback((which: "tech" | "designer" | "diplomacy" | null) => {
    setTechOpen(which === "tech");
    setDesignerOpen(which === "designer");
    setDiplomacyOpen(which === "diplomacy");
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
      openOverlay(null);
      setColonyPlanet(planetId);
    },
    [game, enterSystem, openOverlay],
  );

  // Development only: lets the browser console inspect and stage game states.
  useEffect(() => {
    if (!import.meta.env.DEV) return;
    (window as unknown as { __game: unknown }).__game = { get: () => game, set: setGame };
  }, [game]);

  const issue = useCallback((command: Command) => setPending((p) => [...p, command]), []);

  /**
   * Run a cheat. It works on the game with this cycle's orders in, so they're
   * kept, but can't be undone after. It reads the latest game through a ref, so
   * cheats run back to back each see the one before.
   */
  const cheatScene = useRef({ view, here: null as SystemId | null, busy: false });
  cheatScene.current = { view, here: mode.kind === "system" ? mode.systemId : selectedSystem, busy: fight !== null || battle !== null };
  const cheat = useCallback((input: string): string[] => {
    const scene = cheatScene.current;
    if (scene.busy) return ["Not during a battle."];
    const result = runCheat(scene.view, input, { playerId: PLAYER_ID, here: scene.here });
    if (result.state) {
      scene.view = result.state;
      setGame(result.state);
      setPending([]);
    }
    return result.lines;
  }, []);

  // Cheats from the browser console too: lanefall.cheat("research all").
  useEffect(() => {
    (window as unknown as { lanefall: unknown }).lanefall = {
      cheat: (input: string) => console.log(cheat(input).join("\n")),
    };
  }, [cheat]);

  /** The turn is resolved: show its results. */
  const finishTurn = useCallback(
    (result: TurnResult) => {
      setGame(result.state);
      try {
        writeSave(result.state, config, "Autosave", AUTOSAVE);
      } catch {
        // A full storage only costs the autosave.
      }
      setPending([]);
      setReport({
        turn: game.turn,
        events: result.events.filter(
          (e) => (e.empireId === PLAYER_ID && e.type !== "GameWon") || e.type === "EmpireEliminated",
        ),
      });
      sound.play("endTurn");
      const cue = turnCue(result.events, PLAYER_ID);
      if (cue) window.setTimeout(() => sound.play(cue), 650);
    },
    [game, config],
  );

  /**
   * Resolve the turn as far as it goes: to the end, or to the next battle
   * round that needs the player's orders. `current` is the battle on screen,
   * which shows its end before anything else happens.
   */
  const advance = useCallback(
    (ai: CommandBatch[], commands: Command[], plans: Record<string, BattlePlan>, current: LiveBattle | null) => {
      const step = stepTurn(game, [{ empireId: PLAYER_ID, commands, battles: plans }, ...ai]);
      const base = { ai, commands, plans, next: step };
      if (current && (step.kind === "done" || step.battle.systemId !== current.systemId)) {
        const final =
          step.kind === "done"
            ? step.result.events.flatMap((e) =>
                e.type === "Battle" && e.empireId === PLAYER_ID && e.systemId === current.systemId ? [e.report] : [],
              )[0]
            : step.finished.find((r) => r.systemId === current.systemId);
        setFight({ ...base, systemId: current.systemId, report: final ?? current.report, pending: null });
        return;
      }
      if (step.kind === "battle") {
        setFight({ ...base, systemId: step.battle.systemId, report: step.battle.report, pending: step.battle });
        return;
      }
      setFight(null);
      finishTurn(step.result);
    },
    [game, finishTurn],
  );

  const endTurn = useCallback(() => {
    if (game.victory || fight) return;
    // The AI empires plan from the same state the player saw, so nobody reacts to anyone else's orders this turn.
    const ai = game.empires
      .filter((e) => e.id !== PLAYER_ID && !e.eliminated)
      .map((e) => ({ empireId: e.id, commands: planTurn(game, e.id) }));
    advance(ai, pending, {}, null);
  }, [game, pending, fight, advance]);

  /** The player's orders for the next round of the battle on screen. */
  const battleOrders = useCallback(
    (orders: RoundOrders | "auto") => {
      if (!fight) return;
      const key = String(fight.systemId);
      const before = fight.plans[key];
      const rounds = Array.isArray(before) ? before : [];
      // Auto-resolve: empty orders leave every remaining round to the captains.
      const added = orders === "auto" ? Array.from({ length: Math.max(0, CONTENT.combat.maxRounds - rounds.length) }, () => ({})) : [orders];
      advance(fight.ai, fight.commands, { ...fight.plans, [key]: [...rounds, ...added] }, fight);
    },
    [fight, advance],
  );

  const afterBattle = useCallback(() => {
    if (!fight) return;
    const next = fight.next;
    if (next.kind === "battle") {
      setFight({ ...fight, systemId: next.battle.systemId, report: next.battle.report, pending: next.battle });
      return;
    }
    setFight(null);
    finishTurn(next.result);
  }, [fight, finishTurn]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) return;
      if (e.target instanceof HTMLTextAreaElement) return;
      if (setupOpen || savesOpen || settingsOpen || helpOpen) return;
      // The battle screen has its own keys.
      if (fight || battle) return;
      if (e.key === "`") {
        e.preventDefault();
        setCheatsOpen(true);
        return;
      }
      if (e.key === "?" || (e.key === "/" && e.shiftKey)) {
        setHelpOpen(true);
        return;
      }
      const overlay = techOpen || designerOpen || diplomacyOpen;
      if ((e.key === "z" || e.key === "Z") && (e.ctrlKey || e.metaKey) && !e.shiftKey) {
        e.preventDefault();
        undo();
      } else if (e.key === "Escape") {
        if (overlay) openOverlay(null);
        else if (colonyPlanet !== null) setColonyPlanet(null);
        else if (mode.kind === "system") backToMap();
        else if (selectedFleet !== null) setSelectedFleet(null);
        else setSelectedSystem(null);
      } else if (e.key === "Enter" && e.shiftKey) {
        // Shift+Enter ends the cycle; a held key doesn't end several.
        e.preventDefault();
        if (!e.repeat) endTurn();
      } else if (e.key === "Enter" && mode.kind === "map" && selectedSystem !== null && colonyPlanet === null && !overlay) {
        enterSystem(selectedSystem);
      } else if (e.key === "r" || e.key === "R") {
        openOverlay(techOpen ? null : "tech");
      } else if (e.key === "d" || e.key === "D") {
        openOverlay(designerOpen ? null : "designer");
      } else if (e.key === "e" || e.key === "E") {
        openOverlay(diplomacyOpen ? null : "diplomacy");
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [mode, selectedSystem, selectedFleet, colonyPlanet, techOpen, designerOpen, diplomacyOpen, battle, fight, enterSystem, backToMap, openOverlay, endTurn, undo, setupOpen, savesOpen, settingsOpen, helpOpen]);

  const overlayOpen = techOpen || designerOpen || diplomacyOpen || battle !== null || fight !== null;
  const coach = useMemo<CoachContext>(
    () => ({
      game: view,
      playerId: PLAYER_ID,
      startTurn: world.turn,
      inSystem: mode.kind === "system",
      colonyOpen: colonyPlanet !== null,
      techOpen,
      fleetSelected: selectedFleet !== null,
    }),
    [view, world, mode, colonyPlanet, techOpen, selectedFleet],
  );
  const battleSystems = useMemo(
    () => new Set(report?.events.flatMap((e) => (e.type === "Battle" ? [e.systemId] : [])) ?? []),
    [report],
  );

  return (
    <div className="app">
      <Viewport
        key={settings.palette}
        world={world}
        game={view}
        mode={mode}
        selectedSystem={selectedSystem}
        selectedPlanet={selectedPlanet}
        selectedFleet={selectedFleet}
        battleSystems={battleSystems}
        autoRotate={autoRotate && !reduce}
        paused={overlayOpen || colonyPlanet !== null}
        onSelectSystem={setSelectedSystem}
        onEnterSystem={enterSystem}
        onSelectPlanet={setSelectedPlanet}
        onSelectFleet={selectFleet}
        onMapInteract={stopRotating}
        onSelectedPlanetAt={setSelectedPlanetAt}
        onOpenPlanet={setColonyPlanet}
      />

      {mode.kind === "map" ? (
        <>
          <TopBar
            config={config}
            onNewGame={() => onSetupOpen(true)}
            onSaves={() => onSavesOpen(true)}
            onSettings={() => setSettingsOpen(true)}
            onHelp={() => setHelpOpen(true)}
          />
          <EmpireLegend
            game={view}
            selectedFleet={selectedFleet}
            onSelectSystem={setSelectedSystem}
            onSelectFleet={selectFleet}
            onOpenColony={openColony}
            onOpenDiplomacy={() => openOverlay("diplomacy")}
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
            planetAt={selectedPlanetAt}
          />
        </>
      )}

      {techOpen && <TechScreen game={view} onCommand={issue} onClose={() => setTechOpen(false)} />}
      {designerOpen && <ShipDesigner game={view} onCommand={issue} onClose={() => setDesignerOpen(false)} />}
      {diplomacyOpen && <DiplomacyScreen game={view} onCommand={issue} onClose={() => setDiplomacyOpen(false)} />}
      {battle && !fight && <BattleScreen mode="replay" game={view} report={battle} onClose={() => setBattle(null)} />}
      {fight && (
        <BattleScreen
          mode="live"
          game={game}
          report={fight.report}
          pending={fight.pending}
          onOrders={battleOrders}
          onAutoResolve={() => battleOrders("auto")}
          onContinue={afterBattle}
        />
      )}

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
          onOpenDiplomacy={() => openOverlay("diplomacy")}
          onSelectFleet={selectFleet}
          onSelectSystem={(id) => {
            backToMap();
            setSelectedSystem(id);
          }}
          onViewBattle={setBattle}
          onClose={() => setReport(null)}
        />
      )}

      {game.victory && !victorySeen && !setupOpen && (
        <VictoryScreen game={game} onNewGame={() => onSetupOpen(true)} onClose={() => onVictorySeen(true)} />
      )}

      {/* Tips wait while a turn report shares their corner of the screen. */}
      {!setupOpen && !savesOpen && !settingsOpen && !game.victory && !(report && colonyPlanet === null && !overlayOpen) && (
        <Coach context={coach} />
      )}

      {settingsOpen && <SettingsDialog onClose={() => setSettingsOpen(false)} />}
      {helpOpen && <HelpDialog onClose={() => setHelpOpen(false)} />}

      {cheatsOpen && !fight && !battle && <CheatConsole onRun={cheat} onClose={() => setCheatsOpen(false)} />}

      {setupOpen && (
        <SetupScreen
          initial={{ ...config, seed: randomSeed() }}
          onStart={(c) => onSession(newSession(c))}
          onLoad={() => onSavesOpen(true)}
          onCancel={() => onSetupOpen(false)}
          cancelLabel="Back to the game"
        />
      )}

      {savesOpen && (
        <SaveDialog
          current={{ state: game, config }}
          onLoad={(state, c) => onSession(newSession(c, state))}
          onClose={() => onSavesOpen(false)}
        />
      )}

      <div className="dock">
        <div className="hint" hidden={overlayOpen || colonyPlanet !== null}>
          {mode.kind === "system"
            ? "Drag to rotate · Scroll to zoom · Click a planet for details, double-click to open it · Esc to return"
            : selectedFleet !== null
              ? "Click a star to plot a course · Esc to deselect the fleet"
              : "Drag to rotate · Scroll to zoom · Right-drag to pan · Double-click a star to enter"}
        </div>
        <TurnBar
          game={view}
          pendingCount={pending.length}
          onUndo={undo}
          onEndTurn={endTurn}
          onOpenResearch={() => openOverlay(techOpen ? null : "tech")}
          onOpenDesigner={() => openOverlay(designerOpen ? null : "designer")}
          onOpenDiplomacy={() => openOverlay(diplomacyOpen ? null : "diplomacy")}
          onOpenColony={openColony}
          onSelectFleet={(id) => {
            backToMap();
            selectFleet(id);
          }}
        />
      </div>
    </div>
  );
}

/** A battle the player commands, partway through resolving a turn. */
interface LiveBattle {
  /** The AI's orders for the turn, planned once. */
  ai: CommandBatch[];
  /** The player's orders for the turn. */
  commands: Command[];
  /** The player's battle orders so far, by system. */
  plans: Record<string, BattlePlan>;
  systemId: SystemId;
  report: BattleReport;
  /** Waiting for orders; null once this battle is over. */
  pending: PendingBattle | null;
  /** How the turn stood at the last step: what comes after this battle. */
  next: TurnStep;
}
