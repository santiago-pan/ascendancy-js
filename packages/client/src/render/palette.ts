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

export const EMPIRE_COLORS = [0x4cc9f0, 0xf72585, 0x80ed99, 0xffd166, 0xb388ff, 0xff8c42, 0x06d6a0, 0xef476f] as const;

export function empireColor(index: number): number {
  return EMPIRE_COLORS[index % EMPIRE_COLORS.length]!;
}

export function hex(color: number): string {
  return `#${color.toString(16).padStart(6, "0")}`;
}

export function capitalize(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}
