import { CONTENT, DIFFICULTY_IDS } from "@game/content";
import { GALAXY_SIZES, type GalaxySize } from "@game/sim";
import { useState } from "react";
import { updateSettings, useSettings } from "../../game/settings";
import { type GameConfig, clampEmpires, randomSeed } from "../../game/setup";

interface Props {
  initial: GameConfig;
  onStart(config: GameConfig): void;
  onLoad(): void;
  /** Present when there's a game to go back to. */
  onCancel?: () => void;
}

const SIZE_LABEL: Record<GalaxySize, string> = { small: "Small", medium: "Medium", large: "Large" };

/** Everything chosen before a game starts. */
export function SetupScreen({ initial, onStart, onLoad, onCancel }: Props) {
  const [config, setConfig] = useState<GameConfig>(initial);
  const set = (patch: Partial<GameConfig>) => setConfig((c) => ({ ...c, ...patch }));
  const maxEmpires = GALAXY_SIZES[config.size].maxEmpires;
  const settings = useSettings();

  return (
    <div className="overlay-screen setup-screen">
      <div className="setup panel">
        <header className="setup-head">
          <div>
            <h2>New game</h2>
            <p className="muted small">
              The precursor gates have gone dark and the lanes are open to anyone. Win by conquest, or by waking a
              Keystone Gate.
            </p>
          </div>
          <div className="setup-head-actions">
            <button onClick={onLoad}>Load a saved game</button>
            {onCancel && <button onClick={onCancel}>Back to the game</button>}
          </div>
        </header>

        <section>
          <h3>Your species</h3>
          <div className="species-grid">
            <button
              className={`species-card ${config.species === null ? "active" : ""}`}
              onClick={() => set({ species: null })}
            >
              <strong>Random</strong>
              <span className="muted small">Let the seed decide.</span>
            </button>
            {Object.entries(CONTENT.species).map(([id, sp]) => (
              <button
                key={id}
                className={`species-card ${config.species === id ? "active" : ""}`}
                onClick={() => set({ species: id })}
                title={sp.description}
              >
                <strong>{sp.name}</strong>
                <span className="small">{sp.abilityText}</span>
                <span className="muted tiny">{sp.description}</span>
              </button>
            ))}
          </div>
        </section>

        <div className="setup-row">
          <section>
            <h3>Cluster</h3>
            <label className="field">
              Size
              <select
                value={config.size}
                onChange={(e) => {
                  const size = e.target.value as GalaxySize;
                  set({ size, empires: clampEmpires(size, config.empires) });
                }}
              >
                {(Object.keys(GALAXY_SIZES) as GalaxySize[]).map((s) => (
                  <option key={s} value={s}>
                    {SIZE_LABEL[s]} ({GALAXY_SIZES[s].systems} stars)
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              Empires
              <select value={config.empires} onChange={(e) => set({ empires: Number(e.target.value) })}>
                {Array.from({ length: maxEmpires - 1 }, (_, i) => i + 2).map((n) => (
                  <option key={n} value={n}>
                    {n} (you and {n - 1} more)
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              Seed
              <span className="seed-input">
                <input
                  value={config.seed}
                  onChange={(e) => set({ seed: e.target.value })}
                  spellCheck={false}
                  size={12}
                />
                <button type="button" onClick={() => set({ seed: randomSeed() })} title="A new random seed">
                  ⟳
                </button>
              </span>
            </label>
          </section>

          <section>
            <h3>Difficulty</h3>
            {DIFFICULTY_IDS.map((id) => (
              <label key={id} className="choice">
                <input type="radio" name="difficulty" checked={config.difficulty === id} onChange={() => set({ difficulty: id })} />
                <span>
                  <strong>{CONTENT.difficulty[id].name}</strong>
                  <span className="muted small"> — {CONTENT.difficulty[id].description}</span>
                </span>
              </label>
            ))}
          </section>

          <section>
            <h3>Victory</h3>
            <p className="muted small">
              Eliminating every rival always wins, and so does completing a {CONTENT.buildings.keystone?.name ?? "Keystone Gate"}.
            </p>
            <label className="field">
              Turn limit
              <select
                value={config.turnLimit ?? ""}
                onChange={(e) => set({ turnLimit: e.target.value ? Number(e.target.value) : null })}
              >
                <option value="">None</option>
                {CONTENT.victory.turnLimits.map((t) => (
                  <option key={t} value={t}>
                    {t} turns, then the best score wins
                  </option>
                ))}
              </select>
            </label>
          </section>
        </div>

        <footer className="setup-foot">
          <label className="toggle">
            <input
              type="checkbox"
              checked={settings.tutorial}
              onChange={(e) => updateSettings({ tutorial: e.target.checked, tutorialSeen: e.target.checked ? [] : settings.tutorialSeen })}
            />
            Show tips for new players
          </label>
          <button
            className="primary end-turn"
            disabled={config.seed.trim() === ""}
            onClick={() => onStart({ ...config, seed: config.seed.trim() })}
          >
            Start game
          </button>
        </footer>
      </div>
    </div>
  );
}
