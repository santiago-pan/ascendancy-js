import { CONTENT } from "@game/content";
import { type GameState, researchEtas } from "@game/sim";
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
}

export function TurnBar({ game, pendingCount, onUndo, onEndTurn, onOpenResearch, onOpenDesigner, onOpenDiplomacy }: Props) {
  const offers = game.proposals.filter((p) => p.to === PLAYER_ID && p.turn < game.turn).length;
  const me = game.empires.find((e) => e.id === PLAYER_ID)!;
  const head = me.research.queue[0];
  const eta = head ? researchEtas(game, PLAYER_ID)[0]! : null;
  return (
    <div className="turnbar panel">
      <div className="turn-number">
        Cycle {game.turn}
        {game.turnLimit !== null && <span className="muted small"> / {game.turnLimit}</span>}
      </div>
      <button className="research-button" onClick={onOpenResearch} title="Open research (R)">
        <span style={{ color: RESOURCE_STYLE.research.color }}>Research</span>{" "}
        {head ? (
          <>
            {CONTENT.techs[head]!.name}{" "}
            <span className="muted">
              · {Number.isFinite(eta) ? `${eta}c` : "never"}
            </span>
          </>
        ) : (
          <span className="pick">choose a tech ({me.stockpile.research} banked)</span>
        )}
      </button>
      <button onClick={onOpenDesigner} title="Design ships (D)">
        Ships
      </button>
      <button onClick={onOpenDiplomacy} title="Diplomacy (E): influence is spent on treaties and gifts">
        Diplomacy <span style={{ color: RESOURCE_STYLE.influence.color }}>{me.stockpile.influence}</span>
        {offers > 0 && <span className="badge">{offers}</span>}
      </button>
      <button onClick={onUndo} disabled={pendingCount === 0} title="Undo your last order this cycle">
        Undo{pendingCount > 0 ? ` (${pendingCount})` : ""}
      </button>
      <button className="end-turn" data-sfx="none" onClick={onEndTurn} disabled={game.victory !== null}>
        {game.victory ? "Game over" : "End cycle"}
      </button>
    </div>
  );
}
