import { CONTENT, type SpeciesId } from "@game/content";
import { GALAXY_SIZES, type GalaxySize, type GameSetup } from "@game/sim";

/** What the new-game form controls. Mirrored in the URL hash so a cluster can be shared. */
export interface GameConfig {
  seed: string;
  size: GalaxySize;
  empires: number;
  /** The player's species; null lets the seed pick. */
  species: SpeciesId | null;
}

const SIZES: readonly GalaxySize[] = ["small", "medium", "large"];

export function randomSeed(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(5));
  return Array.from(bytes, (b) => (b % 36).toString(36)).join("") + (bytes[0]! % 10);
}

export function clampEmpires(size: GalaxySize, n: number): number {
  return Math.max(2, Math.min(GALAXY_SIZES[size].maxEmpires, Math.round(n)));
}

export function defaultConfig(): GameConfig {
  return { seed: randomSeed(), size: "medium", empires: 4, species: null };
}

export function toSetup(config: GameConfig): GameSetup {
  return {
    seed: config.seed,
    galaxySize: config.size,
    empires: Array.from({ length: config.empires }, (_, i) => ({
      id: `e${i + 1}`,
      name: i === 0 ? "Your Empire" : `Empire ${i + 1}`,
      ...(i === 0 && config.species ? { species: config.species } : {}),
    })),
  };
}

export function readHash(hash: string): GameConfig | null {
  const params = new URLSearchParams(hash.replace(/^#/, ""));
  const seed = params.get("seed");
  const size = params.get("size") as GalaxySize | null;
  if (!seed || !size || !SIZES.includes(size)) return null;
  const species = params.get("species");
  return {
    seed,
    size,
    empires: clampEmpires(size, Number(params.get("empires") ?? 4) || 4),
    species: species && CONTENT.species[species] ? species : null,
  };
}

export function writeHash(config: GameConfig): string {
  const params = new URLSearchParams({ seed: config.seed, size: config.size, empires: String(config.empires) });
  if (config.species) params.set("species", config.species);
  return `#${params}`;
}
