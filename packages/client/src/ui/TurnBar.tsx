import type { GameState } from "@game/sim";
import { PLAYER_ID } from "../game/player";
import { RESOURCE_STYLE } from "../render/palette";

interface Props {
  game: GameState;
  pendingCount: number;
  onUndo(): void;
  onEndTurn(): void;
}

export function TurnBar({ game, pendingCount, onUndo, onEndTurn }: Props) {
  const me = game.empires.find((e) => e.id === PLAYER_ID)!;
  return (
    <div className="turnbar panel">
      <div className="turn-number">Turn {game.turn}</div>
      <div className="stock" title="Research stockpile (spent on technology in M4)">
        <span style={{ color: RESOURCE_STYLE.research.color }}>Research</span> {me.stockpile.research}
      </div>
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
