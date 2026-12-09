import { CONTENT } from "@game/content";
import { type FleetId, type GameState, type PlanetId, researchEtas } from "@game/sim";
import { useMemo } from "react";
import { type Attention, attention } from "../game/attention";
import { PLAYER_ID } from "../game/player";
import { RESOURCE_STYLE } from "../render/palette";

interface Props {
  game: GameState;
  pendingCount: number;
  onUndo(): void;
  onEndTurn(): void;
  onOpenResearch(): void;
  onOpenDesigner(): void;
  onOpenDiplomacy(): void;
  onOpenColony(planetId: PlanetId): void;
  onSelectFleet(fleetId: FleetId): void;
}

export function TurnBar(p: Props) {
  const { game, pendingCount } = p;
  const offers = game.proposals.filter((o) => o.to === PLAYER_ID && o.turn < game.turn).length;
  const me = game.empires.find((e) => e.id === PLAYER_ID)!;
  const head = me.research.queue[0];
  const eta = head ? researchEtas(game, PLAYER_ID)[0]! : null;
  const todo = useMemo(() => attention(game), [game]);
  const over = game.victory !== null;

  const todoText = (a: Attention): string => {
    switch (a.kind) {
      case "research":
        return "Choose a tech to research";
      case "idleColony":
        return `${game.galaxy.planets[a.planetId]!.name} has nothing to build`;
      case "offers":
        return `${a.count} offer${a.count === 1 ? "" : "s"} to answer`;
      case "idleSettler":
        return `${game.fleets.find((f) => f.id === a.fleetId)?.name ?? "A colony ship"} is waiting for orders`;
    }
  };
  const todoGo = (a: Attention) => {
    if (a.kind === "research") p.onOpenResearch();
    else if (a.kind === "idleColony") p.onOpenColony(a.planetId);
    else if (a.kind === "offers") p.onOpenDiplomacy();
    else p.onSelectFleet(a.fleetId);
  };

  return (
    <div className="turnbar panel">
      <div className="turn-number">
        Cycle {game.turn}
        {game.turnLimit !== null && <span className="muted small"> / {game.turnLimit}</span>}
      </div>
      <button className="research-button" onClick={p.onOpenResearch} title="Open research (R)">
        <span style={{ color: RESOURCE_STYLE.research.color }}>Research</span>{" "}
        {head ? (
          <>
            {CONTENT.techs[head]!.name}{" "}
            <span className="muted">· {Number.isFinite(eta) ? `${eta}c` : "never"}</span>
          </>
        ) : (
          <span className="pick">choose a tech ({me.stockpile.research} banked)</span>
        )}
      </button>
      <button onClick={p.onOpenDesigner} title="Design ships (D)">
        Ships
      </button>
      <button onClick={p.onOpenDiplomacy} title="Diplomacy (E): influence is spent on treaties and gifts">
        Diplomacy <span style={{ color: RESOURCE_STYLE.influence.color }}>{me.stockpile.influence}</span>
        {offers > 0 && <span className="badge">{offers}</span>}
      </button>
      <button onClick={p.onUndo} disabled={pendingCount === 0} title="Undo your last order this cycle">
        Undo{pendingCount > 0 ? ` (${pendingCount})` : ""}
      </button>

      <div className="end-cycle">
        {todo.length > 0 && !over && (
          <div className="todo-pop panel" role="list" aria-label="Before you end the cycle">
            <div className="todo-title">Before you end the cycle</div>
            {todo.slice(0, 6).map((a, i) => (
              <button key={i} role="listitem" className={`todo-item ${a.kind}`} onClick={() => todoGo(a)}>
                <span className="todo-dot" />
                {todoText(a)}
                <span className="todo-go">→</span>
              </button>
            ))}
            {todo.length > 6 && <div className="muted tiny todo-more">and {todo.length - 6} more</div>}
            <div className="muted tiny todo-foot">You can still end it now: these are only reminders.</div>
          </div>
        )}
        <button
          className={`end-cycle-button ${todo.length === 0 && !over ? "ready" : ""}`}
          data-sfx="none"
          onClick={p.onEndTurn}
          disabled={over}
          title={over ? "The game is over" : "End the cycle (Shift+Enter)"}
          aria-keyshortcuts="Shift+Enter"
        >
          <span className="end-label">
            {over ? "Game over" : "End cycle"}
            {!over && <span className="end-keys">⇧ Enter</span>}
          </span>
          <span className="end-disc" aria-hidden>
            <svg viewBox="0 0 24 24" width="20" height="20">
              <path d="M6 5.5l9 6.5-9 6.5z" fill="currentColor" />
              <rect x="16.5" y="5.5" width="2.6" height="13" rx="1" fill="currentColor" />
            </svg>
            {todo.length > 0 && !over && <span className="end-badge">{todo.length}</span>}
          </span>
        </button>
      </div>
    </div>
  );
}
