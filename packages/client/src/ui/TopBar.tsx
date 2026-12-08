import { CONTENT } from "@game/content";
import type { GameConfig } from "../game/setup";

interface Props {
  config: GameConfig;
  onNewGame(): void;
  onSaves(): void;
  autoRotate: boolean;
  /** Reduced motion is on, so the map holds still. */
  autoRotateBlocked: boolean;
  onAutoRotate(on: boolean): void;
  onSettings(): void;
  onHelp(): void;
}

/** The game menu: what this game is, and new, save, load and settings. */
export function TopBar({ config, onNewGame, onSaves, autoRotate, autoRotateBlocked, onAutoRotate, onSettings, onHelp }: Props) {
  return (
    <header className="topbar panel">
      <div className="brand">Untitled 4X</div>
      <div className="muted small" title="Share the page's address to share this cluster">
        seed {config.seed} · {config.size} · {config.empires} empires · {CONTENT.difficulty[config.difficulty].name}
        {config.turnLimit !== null && ` · ${config.turnLimit} turns`}
      </div>
      <nav className="controls" aria-label="Game menu">
        <button onClick={onNewGame}>New game</button>
        <button onClick={onSaves}>Save / load</button>
        <button onClick={onSettings}>Settings</button>
        <button onClick={onHelp} aria-label="Controls" title="Controls (?)">
          ?
        </button>
        <label className="toggle" title={autoRotateBlocked ? "Off while motion is reduced (Settings)" : undefined}>
          <input
            type="checkbox"
            checked={autoRotate}
            disabled={autoRotateBlocked}
            onChange={(e) => onAutoRotate(e.target.checked)}
          />
          Auto-rotate
        </label>
      </nav>
    </header>
  );
}
