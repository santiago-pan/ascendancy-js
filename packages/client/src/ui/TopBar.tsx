import { CONTENT } from "@game/content";
import { GALAXY_SIZES, type GalaxySize } from "@game/sim";
import { useEffect, useState } from "react";
import { type GameConfig, clampEmpires, randomSeed } from "../game/setup";

interface Props {
  config: GameConfig;
  onConfig(config: GameConfig): void;
  autoRotate: boolean;
  onAutoRotate(on: boolean): void;
}

const SIZE_LABEL: Record<GalaxySize, string> = { small: "Small", medium: "Medium", large: "Large" };

export function TopBar({ config, onConfig, autoRotate, onAutoRotate }: Props) {
  const [seed, setSeed] = useState(config.seed);
  useEffect(() => setSeed(config.seed), [config.seed]);

  const maxEmpires = GALAXY_SIZES[config.size].maxEmpires;

  return (
    <header className="topbar panel">
      <div className="brand">
        Untitled 4X <span className="muted">· cluster preview</span>
      </div>
      <form
        className="controls"
        onSubmit={(e) => {
          e.preventDefault();
          const trimmed = seed.trim();
          if (trimmed) onConfig({ ...config, seed: trimmed });
        }}
      >
        <label>
          Seed
          <input value={seed} onChange={(e) => setSeed(e.target.value)} spellCheck={false} size={10} />
        </label>
        <label>
          Size
          <select
            value={config.size}
            onChange={(e) => {
              const size = e.target.value as GalaxySize;
              onConfig({ ...config, size, empires: clampEmpires(size, config.empires) });
            }}
          >
            {(Object.keys(GALAXY_SIZES) as GalaxySize[]).map((s) => (
              <option key={s} value={s}>
                {SIZE_LABEL[s]} ({GALAXY_SIZES[s].systems} stars)
              </option>
            ))}
          </select>
        </label>
        <label>
          Empires
          <select
            value={config.empires}
            onChange={(e) => onConfig({ ...config, empires: Number(e.target.value) })}
          >
            {Array.from({ length: maxEmpires - 1 }, (_, i) => i + 2).map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </select>
        </label>
        <label>
          Species
          <select
            value={config.species ?? ""}
            title={config.species ? CONTENT.species[config.species]!.abilityText : "Picked by the seed"}
            onChange={(e) => onConfig({ ...config, species: e.target.value || null })}
          >
            <option value="">Random</option>
            {Object.entries(CONTENT.species).map(([id, sp]) => (
              <option key={id} value={id}>
                {sp.name}
              </option>
            ))}
          </select>
        </label>
        <button type="submit">Generate</button>
        <button type="button" onClick={() => onConfig({ ...config, seed: randomSeed() })}>
          Random
        </button>
        <label className="toggle">
          <input type="checkbox" checked={autoRotate} onChange={(e) => onAutoRotate(e.target.checked)} />
          Auto-rotate
        </label>
      </form>
    </header>
  );
}
