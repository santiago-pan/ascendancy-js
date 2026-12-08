import type { ResourceId, TerrainId } from "@game/content";
import type { OrbitZone, PlanetKind, PlanetSize, StarClass } from "@game/sim";

/** Sim coordinates (±1000) → scene units (±10). */
export const WORLD_SCALE = 0.01;

export const STAR_COLORS: Record<StarClass, number> = {
  M: 0xff7a4d,
  K: 0xffb168,
  G: 0xffe8a3,
  F: 0xfff7e6,
  A: 0xd5e3ff,
  B: 0x9dbcff,
};

/** Relative visual size of each star class. */
export const STAR_SCALE: Record<StarClass, number> = { M: 0.75, K: 0.85, G: 1, F: 1.1, A: 1.25, B: 1.45 };

export const STAR_CLASS_LABEL: Record<StarClass, string> = {
  M: "Red dwarf",
  K: "Orange dwarf",
  G: "Yellow star",
  F: "White star",
  A: "Blue-white star",
  B: "Blue giant",
};

export const PLANET_COLORS: Record<PlanetKind, number> = {
  terran: 0x4f9b6a,
  ocean: 0x2f6fbf,
  jungle: 0x2e7d32,
  arid: 0xb9925a,
  desert: 0xd9b36c,
  tundra: 0x9fb4b8,
  ice: 0xdcefff,
  barren: 0x8a8580,
  volcanic: 0xb3462a,
  toxic: 0x9bb83a,
  gas: 0xc9a27e,
};

export const PLANET_RADIUS: Record<PlanetSize, number> = {
  tiny: 0.22,
  small: 0.32,
  medium: 0.42,
  large: 0.56,
  huge: 0.72,
};

export const ZONE_LABEL: Record<OrbitZone, string> = { hot: "Hot", temperate: "Temperate", cold: "Cold" };

/** Empire colours. The colour-blind set follows the Okabe–Ito palette, lightened to read on a dark sky. */
export const EMPIRE_PALETTES = {
  standard: [0x4cc9f0, 0xf72585, 0x80ed99, 0xffd166, 0xb388ff, 0xff8c42, 0x06d6a0, 0xef476f],
  colorblind: [0x56b4e9, 0xe69f00, 0x2fc495, 0xf0e442, 0x4a90e2, 0xe0631a, 0xcc79a7, 0xf2f2f2],
} as const satisfies Record<string, readonly number[]>;

export type EmpirePalette = keyof typeof EMPIRE_PALETTES;

let palette: EmpirePalette = "standard";

/** Choose the empire colours; views built afterwards use them. */
export function setEmpirePalette(p: EmpirePalette): void {
  palette = p;
}

export function empireColor(index: number): number {
  const colors = EMPIRE_PALETTES[palette];
  return colors[index % colors.length]!;
}

export function hex(color: number): string {
  return `#${color.toString(16).padStart(6, "0")}`;
}

export function capitalize(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

// ---------- colony screen ----------


export const TERRAIN_COLORS: Record<TerrainId, string> = {
  plain: "#3d4a5c",
  fertile: "#3b7a4b",
  ore: "#8a5636",
  anomaly: "#2a7a8a",
  relic: "#71519a",
  rough: "#20242c",
};

export const RESOURCE_STYLE: Record<ResourceId, { label: string; short: string; color: string }> = {
  food: { label: "Food", short: "F", color: "#7bd389" },
  industry: { label: "Industry", short: "I", color: "#f29e4c" },
  research: { label: "Research", short: "R", color: "#6cb4ff" },
  influence: { label: "Influence", short: "Inf", color: "#c49bff" },
};

/** Map-glyph colour and two-letter code per building. Unknown buildings fall back to grey. */
const BUILDING_STYLE: Record<string, { color: string; code: string }> = {
  core: { color: "#e8c15a", code: "CC" },
  dwelling: { color: "#cfd8e6", code: "DW" },
  grow_dome: { color: "#7bd389", code: "GD" },
  forge: { color: "#f29e4c", code: "FG" },
  spire: { color: "#6cb4ff", code: "RS" },
  assembly: { color: "#c49bff", code: "AH" },
  keystone: { color: "#ffe08a", code: "KG" },
};

export function buildingStyle(id: string): { color: string; code: string } {
  return BUILDING_STYLE[id] ?? { color: "#9aa4b5", code: id.slice(0, 2).toUpperCase() };
}

/** Each species' colour and the kind of world shown behind it on the new-game screen. */
export const SPECIES_LOOK: Record<string, { color: string; world: PlanetKind }> = {
  lithari: { color: "#d9a86c", world: "arid" },
  ostrani: { color: "#7fb8ff", world: "ocean" },
  vaelune: { color: "#f2c46d", world: "gas" },
  krosk: { color: "#ef6f51", world: "volcanic" },
  sefirae: { color: "#c98bff", world: "desert" },
  tilu: { color: "#80ed99", world: "jungle" },
  myrrhid: { color: "#b8d65a", world: "toxic" },
  quorra: { color: "#9be3f2", world: "ice" },
};

export function speciesLook(id: string | null): { color: string; world: PlanetKind } {
  return (id && SPECIES_LOOK[id]) || { color: "#dbe6ff", world: "terran" };
}
