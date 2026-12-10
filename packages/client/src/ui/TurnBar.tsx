import { CONTENT } from "@game/content";
import {
  type FleetId,
  type GameState,
  type PlanetId,
  researchEtas,
  techCost,
} from "@game/sim";
import { useMemo, useState } from "react";
import { type Attention, attention } from "../game/attention";
import { fmtCyclesShort } from "../game/calendar";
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

/**
 * The bar along the bottom: the cycle, the three screens you visit every few cycles (each saying what it
 * holds), undo, and End cycle with the reminders of anything left undone.
 */
export function TurnBar(p: Props) {
  const { game, pendingCount } = p;
  const offers = game.proposals.filter(
    (o) => o.to === PLAYER_ID && o.turn < game.turn,
  ).length;
  const me = game.empires.find((e) => e.id === PLAYER_ID)!;
  const head = me.research.queue[0];
  const eta = head ? researchEtas(game, PLAYER_ID)[0]! : null;
  const progress = head
    ? Math.min(1, me.stockpile.research / techCost(game, me, head))
    : 0;
  const designs = me.designs.length;
  const todo = useMemo(() => attention(game), [game]);
  const over = game.victory !== null;
  const reminders = todo.length > 0 && !over;
  // The reminder list shows on hover, and stays open once clicked (touch screens, and Safari, which doesn't focus buttons).
  const [pinned, setPinned] = useState(false);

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
    setPinned(false);
    if (a.kind === "research") p.onOpenResearch();
    else if (a.kind === "idleColony") p.onOpenColony(a.planetId);
    else if (a.kind === "offers") p.onOpenDiplomacy();
    else p.onSelectFleet(a.fleetId);
  };

  return (
    <div className="turnbar panel">
      <div className="tb-cycle">
        <span className="tb-label">Cycle</span>
        <span className="tb-cycle-value">
          {game.turn}
          {game.turnLimit !== null && (
            <span className="muted"> / {game.turnLimit}</span>
          )}
        </span>
      </div>

      <div className="tb-screens">
        <button
          className={`tb-chip tb-research${head ? "" : " needs"}`}
          onClick={p.onOpenResearch}
          title={
            head
              ? `Researching ${CONTENT.techs[head]!.name}: open research (R)`
              : "Choose what to research (R)"
          }
        >
          <span
            className="tb-label"
            style={{ color: RESOURCE_STYLE.research.color }}
          >
            Research <kbd>R</kbd>
          </span>
          <span className="tb-value">
            {head ? (
              <>
                <span className="tb-tech">{CONTENT.techs[head]!.name}</span>
                <span className="muted"> · {fmtCyclesShort(eta!)}</span>
              </>
            ) : (
              <>
                Choose a tech
                {me.stockpile.research > 0 && (
                  <span className="muted">
                    {" "}
                    · {me.stockpile.research} banked
                  </span>
                )}
              </>
            )}
          </span>
          {head && (
            <span className="tb-progress" aria-hidden>
              <span
                style={{
                  width: `${Math.round(progress * 100)}%`,
                  background: RESOURCE_STYLE.research.color,
                }}
              />
            </span>
          )}
        </button>
        <button
          className="tb-chip"
          onClick={p.onOpenDesigner}
          title="Design ships (D)"
        >
          <span className="tb-label">
            Ships <kbd>D</kbd>
          </span>
          <span className="tb-value">
            {designs} design{designs === 1 ? "" : "s"}
          </span>
        </button>
        <button
          className="tb-chip"
          onClick={p.onOpenDiplomacy}
          title={`Diplomacy (E): influence is spent on treaties and gifts${offers > 0 ? `. ${offers} offer${offers === 1 ? "" : "s"} waiting` : ""}`}
        >
          <span className="tb-label">
            Diplomacy <kbd>E</kbd>
          </span>
          <span className="tb-value">
            <span style={{ color: RESOURCE_STYLE.influence.color }}>
              {me.stockpile.influence.toLocaleString()}
            </span>{" "}
            influence
          </span>
          {offers > 0 && <span className="badge tb-badge">{offers}</span>}
        </button>
      </div>

      <button
        className="tb-undo"
        onClick={p.onUndo}
        disabled={pendingCount === 0}
        aria-label={
          pendingCount > 0
            ? `Undo last order (${pendingCount} this cycle)`
            : "Nothing to undo"
        }
        title={
          pendingCount > 0
            ? `Undo your last order (Ctrl+Z) · ${pendingCount} this cycle`
            : "Nothing to undo this cycle"
        }
      >
        <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden>
          <path
            d="M9 7L4.5 11.5 9 16M5 11.5h9.5a5 5 0 010 10H11"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
        {pendingCount > 0 && (
          <span className="tb-undo-count">{pendingCount}</span>
        )}
      </button>

      <div className="end-cycle" onMouseLeave={() => setPinned(false)}>
        {reminders && (
          <>
            <div
              className={`todo-pop panel${pinned ? " open" : ""}`}
              role="list"
              aria-label="Before you end the cycle"
            >
              <div className="todo-title">Before you end the cycle</div>
              {todo.slice(0, 6).map((a, i) => (
                <button
                  key={i}
                  role="listitem"
                  className={`todo-item ${a.kind}`}
                  onClick={() => todoGo(a)}
                >
                  <span className="todo-dot" />
                  {todoText(a)}
                  <span className="todo-go">→</span>
                </button>
              ))}
              {todo.length > 6 && (
                <div className="muted tiny todo-more">
                  and {todo.length - 6} more
                </div>
              )}
              <div className="muted tiny todo-foot">
                You can still end it now: these are only reminders.
              </div>
            </div>
            <button
              className="tb-todo"
              onClick={() => setPinned((open) => !open)}
              aria-expanded={pinned}
              title="Things you may want to do before ending the cycle"
            >
              <span className="todo-dot" />
              {todo.length} to do
            </button>
          </>
        )}
        <button
          className={`end-cycle-button${!reminders && !over ? " ready" : ""}`}
          data-sfx="none"
          onClick={p.onEndTurn}
          disabled={over}
          title={over ? "The game is over" : "End the cycle (Shift+Enter)"}
          aria-keyshortcuts="Shift+Enter"
        >
          <span className="end-label">{over ? "Game over" : "End cycle"}</span>
          {!over && <span className="end-keys">⇧ Enter</span>}
        </button>
      </div>
    </div>
  );
}
