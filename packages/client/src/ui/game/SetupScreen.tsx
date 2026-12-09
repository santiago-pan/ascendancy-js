import { CONTENT, DIFFICULTY_IDS } from "@game/content";
import { GALAXY_SIZES, type GalaxySize } from "@game/sim";
import { useState } from "react";
import { updateSettings, useSettings } from "../../game/settings";
import { type GameConfig, clampEmpires, randomSeed } from "../../game/setup";
import { speciesLook } from "../../render/palette";
import { Backdrop } from "../title/Backdrop";
import { SpeciesEmblem } from "../title/SpeciesEmblem";

interface Props {
  initial: GameConfig;
  onStart(config: GameConfig): void;
  onLoad(): void;
  onCancel(): void;
  /** What going back leads to: the title, or the game in progress. */
  cancelLabel: string;
}

const SIZE_TEXT: Record<GalaxySize, { name: string; text: string }> = {
  small: { name: "Small", text: "A tight cluster. Rivals are close." },
  medium: { name: "Medium", text: "Room to grow before the borders meet." },
  large: { name: "Large", text: "A long game across a sprawling cluster." },
};

/** Seeds each species' backdrop world, so it always looks the same. */
const WORLD_SEED: Record<string, number> = { lithari: 11, ostrani: 23, vaelune: 5, krosk: 37, sefirae: 2, tilu: 17, myrrhid: 29, quorra: 13 };

/** Everything chosen before a game starts: a people first, then the cluster and the rules. */
export function SetupScreen({ initial, onStart, onLoad, onCancel, cancelLabel }: Props) {
  const [config, setConfig] = useState<GameConfig>(initial);
  const set = (patch: Partial<GameConfig>) => setConfig((c) => ({ ...c, ...patch }));
  const settings = useSettings();
  const maxEmpires = GALAXY_SIZES[config.size].maxEmpires;
  const chosen = config.species ? CONTENT.species[config.species] : null;
  const look = speciesLook(config.species);
  const start = () => onStart({ ...config, seed: config.seed.trim() });

  return (
    <div className="ng-screen">
      <Backdrop world={look.world} seed={config.species ? (WORLD_SEED[config.species] ?? 3) : 41} framing="setup" />
      <div className="ng-vignette" />

      <header className="ng-head">
        <button className="ng-back" onClick={onCancel}>
          ← {cancelLabel}
        </button>
        <div className="ng-title">
          <span className="ng-kicker">New game</span>
          <h2>Choose your people</h2>
        </div>
        <button className="ng-load" onClick={onLoad}>
          Load a saved game
        </button>
      </header>

      <aside className="ng-species" aria-label="Species">
        <button
          className={`ng-species-row ${config.species === null ? "active" : ""}`}
          aria-pressed={config.species === null}
          onClick={() => set({ species: null })}
          style={{ ["--accent" as string]: speciesLook(null).color }}
        >
          <SpeciesEmblem id={null} size={40} />
          <span>
            <strong>Random</strong>
            <span className="muted small">Let the cluster decide</span>
          </span>
        </button>
        {Object.entries(CONTENT.species).map(([id, sp]) => (
          <button
            key={id}
            className={`ng-species-row ${config.species === id ? "active" : ""}`}
            aria-pressed={config.species === id}
            onClick={() => set({ species: id })}
            style={{ ["--accent" as string]: speciesLook(id).color }}
          >
            <SpeciesEmblem id={id} size={40} />
            <span>
              <strong>{sp.name}</strong>
              <span className="muted small">{sp.abilityText}</span>
            </span>
          </button>
        ))}
      </aside>

      <section className="ng-hero" style={{ ["--accent" as string]: look.color }} aria-live="polite">
        <SpeciesEmblem id={config.species} size={84} />
        <div>
          <h1>{chosen ? chosen.name : "A people unknown"}</h1>
          <p className="ng-lore">
            {chosen
              ? chosen.description
              : "Leave it to chance: you'll learn who you are when the game begins, and so will everyone else."}
          </p>
          {chosen && (
            <p className="ng-trait">
              <span className="ng-trait-label">Trait</span>
              {chosen.abilityText}
            </p>
          )}
        </div>
      </section>

      <aside className="ng-rules" aria-label="Cluster and rules">
        <h3>The cluster</h3>
        <div className="ng-cards three" role="radiogroup" aria-label="Cluster size">
          {(Object.keys(GALAXY_SIZES) as GalaxySize[]).map((s) => (
            <button
              key={s}
              role="radio"
              aria-checked={config.size === s}
              className={`ng-card ${config.size === s ? "active" : ""}`}
              onClick={() => set({ size: s, empires: clampEmpires(s, config.empires) })}
              title={SIZE_TEXT[s].text}
            >
              <strong>{SIZE_TEXT[s].name}</strong>
              <span>{GALAXY_SIZES[s].systems} stars</span>
            </button>
          ))}
        </div>
        <p className="muted small ng-note">{SIZE_TEXT[config.size].text}</p>

        <div className="ng-stepper">
          <span>Rival empires</span>
          <div>
            <button
              aria-label="Fewer rivals"
              disabled={config.empires <= 2}
              onClick={() => set({ empires: clampEmpires(config.size, config.empires - 1) })}
            >
              −
            </button>
            <output aria-live="polite">{config.empires - 1}</output>
            <button
              aria-label="More rivals"
              disabled={config.empires >= maxEmpires}
              onClick={() => set({ empires: clampEmpires(config.size, config.empires + 1) })}
            >
              +
            </button>
          </div>
        </div>

        <h3>Difficulty</h3>
        <div className="ng-cards three" role="radiogroup" aria-label="Difficulty">
          {DIFFICULTY_IDS.map((id) => (
            <button
              key={id}
              role="radio"
              aria-checked={config.difficulty === id}
              className={`ng-card ${config.difficulty === id ? "active" : ""}`}
              onClick={() => set({ difficulty: id })}
              title={CONTENT.difficulty[id].description}
            >
              <strong>{CONTENT.difficulty[id].name}</strong>
            </button>
          ))}
        </div>
        <p className="muted small ng-note">{CONTENT.difficulty[config.difficulty].description}</p>

        <h3>Victory</h3>
        <div className="ng-chips" role="radiogroup" aria-label="Time limit">
          {[null, ...CONTENT.victory.turnLimits].map((t) => (
            <button
              key={t ?? "none"}
              role="radio"
              aria-checked={config.turnLimit === t}
              className={`ng-chip ${config.turnLimit === t ? "active" : ""}`}
              onClick={() => set({ turnLimit: t })}
            >
              {t === null ? "No limit" : `${t} cycles`}
            </button>
          ))}
        </div>
        <p className="muted small ng-note">
          Conquer every rival or complete a {CONTENT.buildings.keystone?.name ?? "Keystone Gate"}
          {config.turnLimit !== null ? `; after ${config.turnLimit} cycles the best score wins.` : "."}
        </p>

        <details className="ng-advanced">
          <summary>Advanced</summary>
          <label className="field">
            Cluster seed
            <span className="seed-input">
              <input value={config.seed} onChange={(e) => set({ seed: e.target.value })} spellCheck={false} size={12} />
              <button type="button" onClick={() => set({ seed: randomSeed() })} title="A new random seed" aria-label="New random seed">
                ⟳
              </button>
            </span>
          </label>
          <span className="muted tiny">The same seed and choices make the same cluster, so a game can be shared.</span>
        </details>

        <label className="toggle ng-tips">
          <input
            type="checkbox"
            checked={settings.tutorial}
            onChange={(e) => updateSettings({ tutorial: e.target.checked, tutorialSeen: e.target.checked ? [] : settings.tutorialSeen })}
          />
          Show tips for new players
        </label>

        <button className="ng-launch" disabled={config.seed.trim() === ""} onClick={start} data-sfx="endTurn">
          <span>Launch</span>
          <span className="ng-launch-sub">
            {SIZE_TEXT[config.size].name} cluster · {config.empires - 1} {config.empires === 2 ? "rival" : "rivals"} ·{" "}
            {CONTENT.difficulty[config.difficulty].name}
          </span>
        </button>
      </aside>
    </div>
  );
}
