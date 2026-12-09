import { CONTENT } from "@game/content";
import { type GameState, standings } from "@game/sim";
import { PLAYER_ID } from "../../game/player";
import { empireColor, hex } from "../../render/palette";
import { fmtCycle } from "../../game/calendar";

interface Props {
  game: GameState;
  onNewGame(): void;
  onClose(): void;
}

const HOW = {
  conquest: "by conquest: every rival is gone",
  ascension: "by waking a Keystone Gate",
  score: "on score, when time ran out",
} as const;

/** How the game ended, and where everyone finished. */
export function VictoryScreen({ game, onNewGame, onClose }: Props) {
  const v = game.victory!;
  const won = v.winner === PLAYER_ID;
  const name = (id: string) => game.empires.find((e) => e.id === id)!.name;
  return (
    <div className="modal-backdrop">
      <div className={`modal panel victory ${won ? "won" : "lost"}`}>
        <h2>{won ? "Victory" : "Defeat"}</h2>
        <p>
          {won ? "You won" : `${name(v.winner)} won`} {HOW[v.kind]} in {fmtCycle(v.turn)}.
        </p>
        <table className="standings">
          <thead>
            <tr>
              <th>Empire</th>
              <th>Species</th>
              <th>Colonies</th>
              <th>Score</th>
            </tr>
          </thead>
          <tbody>
            {standings(game).map((s) => {
              const i = game.empires.findIndex((e) => e.id === s.empireId);
              const e = game.empires[i]!;
              return (
                <tr key={s.empireId} className={s.empireId === v.winner ? "winner" : ""}>
                  <td>
                    <span className="swatch" style={{ background: hex(empireColor(i)) }} />
                    {e.name}
                    {e.eliminated && <span className="muted"> · eliminated</span>}
                  </td>
                  <td>{CONTENT.species[e.species]?.name}</td>
                  <td>{game.colonies.filter((c) => c.empireId === e.id).length}</td>
                  <td>{s.score}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
        <div className="modal-actions">
          <button onClick={onClose}>Look around</button>
          <button className="primary" onClick={onNewGame}>
            New game
          </button>
        </div>
      </div>
    </div>
  );
}
