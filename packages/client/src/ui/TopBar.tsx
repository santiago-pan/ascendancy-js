import { CONTENT } from "@game/content";
import type { GameConfig } from "../game/setup";

interface Props {
  config: GameConfig;
  onNewGame(): void;
  onSaves(): void;
  autoRotate: boolean;
  onAutoRotate(on: boolean): void;
}

/** The game menu: what this game is, and new, save and load. */
export function TopBar({ config, onNewGame, onSaves, autoRotate, onAutoRotate }: Props) {
  return (
    <header className="topbar panel">
      <div className="brand">Untitled 4X</div>
      <div className="muted small" title="Share the page's address to share this cluster">
        seed {config.seed} · {config.size} · {config.empires} empires · {CONTENT.difficulty[config.difficulty].name}
        {config.turnLimit !== null && ` · ${config.turnLimit} turns`}
      </div>
      <div className="controls">
        <button onClick={onNewGame}>New game</button>
        <button onClick={onSaves}>Save / load</button>
        <label className="toggle">
          <input type="checkbox" checked={autoRotate} onChange={(e) => onAutoRotate(e.target.checked)} />
          Auto-rotate
        </label>
      </div>
    </header>
  );
}
