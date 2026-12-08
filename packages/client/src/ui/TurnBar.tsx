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
}

export function TurnBar({ game, pendingCount, onUndo, onEndTurn, onOpenResearch, onOpenDesigner }: Props) {
  const me = game.empires.find((e) => e.id === PLAYER_ID)!;
  const head = me.research.queue[0];
  const eta = head ? researchEtas(game, PLAYER_ID)[0]! : null;
  return (
    <div className="turnbar panel">
      <div className="turn-number">Turn {game.turn}</div>
      <button className="research-button" onClick={onOpenResearch} title="Open research (R)">
        <span style={{ color: RESOURCE_STYLE.research.color }}>Research</span>{" "}
        {head ? (
          <>
            {CONTENT.techs[head]!.name}{" "}
            <span className="muted">
              · {Number.isFinite(eta) ? `${eta}t` : "never"}
            </span>
          </>
        ) : (
          <span className="pick">choose a tech ({me.stockpile.research} banked)</span>
        )}
      </button>
      <button onClick={onOpenDesigner} title="Design ships (D)">
        Ships
      </button>
      <div className="stock" title="Influence stockpile (spent on diplomacy in M8)">
        <span style={{ color: RESOURCE_STYLE.influence.color }}>Influence</span> {me.stockpile.influence}
      </div>
      <button onClick={onUndo} disabled={pendingCount === 0} title="Undo your last order this turn">
        Undo{pendingCount > 0 ? ` (${pendingCount})` : ""}
      </button>
      <button className="end-turn" onClick={onEndTurn}>
        End turn
      </button>
    </div>
  );
}
