import type { TechBranch } from "@game/content";
import type { ReactNode } from "react";

/**
 * Line-art glyphs for techs, drawn on a 24×24 grid in the current text colour.
 * Each tech gets its own; a tech without one falls back to its branch's glyph.
 */
const G: Record<string, ReactNode> = {
  // ---- branches
  leaf: (
    <>
      <path d="M5 19c0-9 6-14 14-14 0 8-5 14-14 14z" />
      <path d="M5 19l8-8" />
    </>
  ),
  gear: (
    <>
      <circle cx="12" cy="12" r="5.5" />
      <circle cx="12" cy="12" r="2.2" />
      <path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3M5.3 5.3l2.1 2.1M16.6 16.6l2.1 2.1M5.3 18.7l2.1-2.1M16.6 7.4l2.1-2.1" />
    </>
  ),
  atom: (
    <>
      <ellipse cx="12" cy="12" rx="9.5" ry="3.6" />
      <ellipse cx="12" cy="12" rx="9.5" ry="3.6" transform="rotate(60 12 12)" />
      <ellipse cx="12" cy="12" rx="9.5" ry="3.6" transform="rotate(120 12 12)" />
      <circle cx="12" cy="12" r="1.4" fill="currentColor" />
    </>
  ),
  columns: (
    <>
      <path d="M3 8l9-5 9 5z" />
      <path d="M3 20.5h18M4.5 17.5h15" />
      <path d="M6.5 9.5v8M10.2 9.5v8M13.8 9.5v8M17.5 9.5v8" />
    </>
  ),

  // ---- biology
  sprout: (
    <>
      <path d="M12 21V11" />
      <path d="M12 14c0-4-3-6-7-6 0 4 3 6 7 6z" />
      <path d="M12 11c0-4 3-6 7-6 0 4-3 6-7 6z" />
      <path d="M6 21h12" />
    </>
  ),
  stack: (
    <>
      <path d="M3.5 11l8.5-6.5 8.5 6.5" />
      <path d="M6 9.5V20h12V9.5" />
      <path d="M6 14.5h12" />
      <path d="M10.8 20v-3h2.4v3" />
    </>
  ),
  helix: (
    <>
      <path d="M8 3c0 5 8 4 8 9s-8 4-8 9" />
      <path d="M16 3c0 5-8 4-8 9s8 4 8 9" />
      <path d="M9.3 6.2h5.4M9.3 17.8h5.4" />
    </>
  ),
  dome: (
    <>
      <path d="M3 19a9 9 0 0 1 18 0" />
      <path d="M1.5 19h21" />
      <path d="M8.5 19v-5h2.4v5M13.1 19v-7.5h2.4V19" />
    </>
  ),
  cycle: (
    <>
      <path d="M5 12a7 7 0 0 1 12-4.9" />
      <path d="M17.5 3.5v4h-4" />
      <path d="M19 12a7 7 0 0 1-12 4.9" />
      <path d="M6.5 20.5v-4h4" />
      <circle cx="12" cy="12" r="1.8" />
    </>
  ),
  heart: (
    <>
      <path d="M12 20s-7.5-4.6-7.5-10.2A4.2 4.2 0 0 1 12 7.3a4.2 4.2 0 0 1 7.5 2.5C19.5 15.4 12 20 12 20z" />
      <path d="M6.5 12.5h3l1.2-2.2 2 4.2 1.2-2h3.6" />
    </>
  ),
  seedworld: (
    <>
      <circle cx="12" cy="15" r="6" />
      <path d="M12 9V3.5" />
      <path d="M12 6c-1.5-2-4-2-4-2s.5 2.6 4 2.6" />
      <path d="M12 6c1.5-2 4-2 4-2s-.5 2.6-4 2.6" />
      <circle cx="9.5" cy="14.5" r="0.9" fill="currentColor" />
      <circle cx="14" cy="17" r="0.9" fill="currentColor" />
      <circle cx="13.5" cy="12.8" r="0.9" fill="currentColor" />
    </>
  ),

  // ---- engineering
  gantry: (
    <>
      <path d="M1.5 20.5h21" />
      <path d="M4 20.5V5h16v15.5" />
      <path d="M12 5v4" />
      <path d="M7 14h10l-2 3H9z" />
    </>
  ),
  drill: (
    <>
      <path d="M9 3h6v5H9z" />
      <path d="M10 8h4l-1.2 8L12 21l-.8-5z" />
      <path d="M3.5 14h4.5M16 14h4.5" />
    </>
  ),
  terrain: (
    <>
      <path d="M2 19.5l6-9 4 5 3-4 7 8z" />
      <path d="M4 5.5h16" />
      <path d="M8 5.5v3M16 5.5v3" />
      <path d="M6.8 7.5L8 8.8l1.2-1.3M14.8 7.5L16 8.8l1.2-1.3" />
    </>
  ),
  flame: (
    <>
      <path d="M9 3h6l1 5H8z" />
      <path d="M12 9c3 3 4 6 0 12-4-6-3-9 0-12z" />
      <path d="M12 13.5c.9 1.4.9 2.8 0 4.5" />
    </>
  ),
  frigate: (
    <>
      <path d="M3 9h10l7 3-7 3H3z" />
      <path d="M7 9v6" />
      <path d="M5 9L4 6h4l1.5 3M5 15l-1 3h4l1.5-3" />
    </>
  ),
  capital: (
    <>
      <path d="M2 9h13l7 3-7 3H2z" />
      <path d="M5 9V6h7l2.5 3M5 15v3h7l2.5-3" />
      <path d="M9 9v6M2 12h4" />
    </>
  ),
  plating: (
    <>
      <path d="M12 3l8 3v6c0 5-4 8-8 9-4-1-8-4-8-9V6z" />
      <path d="M4 11.5h16M12 3v18" />
    </>
  ),
  lattice: (
    <>
      <path d="M12 4.5l3.5 2v4l-3.5 2-3.5-2v-4z" />
      <path d="M8.5 10.5l3.5 2v4l-3.5 2-3.5-2v-4z" />
      <path d="M15.5 10.5l3.5 2v4l-3.5 2-3.5-2v-4z" />
    </>
  ),
  warp: (
    <>
      <path d="M3.5 6l6 6-6 6" />
      <path d="M10.5 6l6 6-6 6" />
      <path d="M20 4.5v15" />
    </>
  ),

  // ---- physics
  radar: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <circle cx="12" cy="12" r="4.5" />
      <path d="M12 12l6.2-5.8" />
      <circle cx="15.5" cy="15" r="1.1" fill="currentColor" />
    </>
  ),
  chip: (
    <>
      <rect x="7" y="7" width="10" height="10" rx="1.2" />
      <rect x="10" y="10" width="4" height="4" />
      <path d="M10 3v4M14 3v4M10 17v4M14 17v4M3 10h4M3 14h4M17 10h4M17 14h4" />
    </>
  ),
  shield: (
    <>
      <path d="M12 3l8 3v6c0 5-4 8-8 9-4-1-8-4-8-9V6z" />
      <path d="M12 7.5l4 1.5v3c0 2.5-2 4-4 4.6-2-.6-4-2.1-4-4.6V9z" />
    </>
  ),
  bolt: <path d="M13.5 2L5 13.5h6.2L10 22l8.5-11.5h-6.2z" />,
  spiral: <path d="M12 12a1.6 1.6 0 1 1 1.6 1.6 3.4 3.4 0 1 1-3.4-3.4 5.4 5.4 0 1 1 5.4 5.4 7.6 7.6 0 1 1-7.6-7.6" />,
  phase: (
    <>
      <path d="M2.5 16a9.5 9.5 0 0 1 19 0" />
      <path d="M6.2 17a6 6 0 0 1 11.6 0" strokeDasharray="2.2 1.8" />
      <circle cx="12" cy="19.5" r="1.7" />
    </>
  ),
  beam: (
    <>
      <path d="M2.5 9h5v6h-5z" />
      <path d="M7.5 12H18" />
      <path d="M7.5 10.2h8M7.5 13.8h8" strokeOpacity="0.5" />
      <path d="M18.5 8.5l3 3.5-3 3.5" />
    </>
  ),

  // ---- society
  scroll: (
    <>
      <path d="M6 3h9l4 4v14H6z" />
      <path d="M15 3v4h4" />
      <path d="M9 11h7M9 14h7M9 17h4" />
    </>
  ),
  crates: (
    <>
      <rect x="3" y="12" width="8" height="8" rx="0.6" />
      <rect x="13" y="12" width="8" height="8" rx="0.6" />
      <rect x="8" y="3.5" width="8" height="8" rx="0.6" />
      <path d="M7 12v3M17 12v3M12 3.5v3" />
    </>
  ),
  speech: (
    <>
      <path d="M3 4.5h11v7H8.5L5.5 14.5v-3H3z" />
      <path d="M16.5 8.5H21v7h-2v3l-3-3H10v-2" />
    </>
  ),
  banner: (
    <>
      <path d="M6 21.5V2.5" />
      <path d="M6 4h12l-3 4 3 4H6" />
    </>
  ),
  people: (
    <>
      <circle cx="8" cy="8" r="2.6" />
      <circle cx="16" cy="8" r="2.6" />
      <path d="M3 19.5c0-3 2.3-5.2 5-5.2s5 2.2 5 5.2" />
      <path d="M11 19.5c0-3 2.3-5.2 5-5.2s5 2.2 5 5.2" />
    </>
  ),
  arch: (
    <>
      <path d="M4 21V12a8 8 0 0 1 16 0v9" />
      <path d="M8.5 21v-9a3.5 3.5 0 0 1 7 0v9" />
      <path d="M10 4.2h4l-.7 4.3h-2.6z" fill="currentColor" fillOpacity="0.35" />
    </>
  ),

  // ---- what a tech gives
  building: (
    <>
      <path d="M4 20.5V9l8-5 8 5v11.5z" />
      <path d="M9.5 20.5v-5h5v5" />
    </>
  ),
  boost: (
    <>
      <path d="M12 20V5" />
      <path d="M6.5 10.5L12 5l5.5 5.5" />
    </>
  ),
  clock: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M12 7v5l3.5 2" />
    </>
  ),
  lock: (
    <>
      <rect x="5" y="11" width="14" height="9.5" rx="1.6" />
      <path d="M8 11V8a4 4 0 0 1 8 0v3" />
    </>
  ),
  check: <path d="M5 12.5l4.5 4.5L19 7.5" />,
  droplet: <path d="M12 3.5c3.5 4.5 6 7.8 6 10.7a6 6 0 0 1-12 0c0-2.9 2.5-6.2 6-10.7z" />,
  lane: (
    <>
      <circle cx="5" cy="17" r="2" />
      <circle cx="19" cy="7" r="2" />
      <path d="M7 15.6l10-7.2" />
      <path d="M13.5 8.2l3.5.2-1.3 3.2" />
    </>
  ),
  dock: (
    <>
      <path d="M3.5 7h17M3.5 17h17M6 7v10M18 7v10" />
      <path d="M9 12h6l-1.8-2M15 12l-1.8 2" />
    </>
  ),
  arm: (
    <>
      <path d="M4 20h8M8 20v-4l5-6 4 2" />
      <circle cx="8" cy="16" r="1.4" />
      <circle cx="13" cy="10" r="1.4" />
      <path d="M17 12l2.5-1.5M17 12l1.5 2.5" />
    </>
  ),
  platform: (
    <>
      <path d="M4 14h16l-2 4H6z" />
      <path d="M12 14V8M12 8l5-3M9 11h6" />
    </>
  ),
  reactive: (
    <>
      <path d="M12 3l7 3v5c0 4.5-3 8-7 10-4-2-7-5.5-7-10V6z" />
      <path d="M12 8l-2 4h4l-2 4" />
    </>
  ),
  ion: (
    <>
      <circle cx="12" cy="12" r="2.5" />
      <path d="M12 3v3M12 18v3M3 12h3M18 12h3" />
      <path d="M6.5 6.5l1.5 1.5M16 16l1.5 1.5M6.5 17.5L8 16M16 8l1.5-1.5" />
    </>
  ),
  hexgrid: (
    <>
      <path d="M8 4.5l4 2.3v4.6l-4 2.3-4-2.3V6.8z" />
      <path d="M16 11.2l4 2.3v4.6l-4 2.3-4-2.3v-4.6z" />
      <path d="M12 6.8l4 2.3v2.1" />
    </>
  ),
  skyshield: (
    <>
      <path d="M3.5 18.5h17" />
      <path d="M5 18.5a7 7 0 0 1 14 0" />
      <path d="M8.5 18.5a3.5 3.5 0 0 1 7 0" />
    </>
  ),
  flask: (
    <>
      <path d="M9.5 3.5h5M10.5 3.5v5L5 18.5a1.3 1.3 0 0 0 1.1 2h11.8a1.3 1.3 0 0 0 1.1-2l-5.5-10v-5" />
      <path d="M7.5 14.5h9" />
    </>
  ),
  helmet: (
    <>
      <path d="M4.5 15a7.5 7.5 0 0 1 15 0v2h-15z" />
      <path d="M12 7.5V5M9 17v3h6v-3" />
    </>
  ),
  house: (
    <>
      <path d="M4 11l8-6.5 8 6.5" />
      <path d="M6 9.5V20h12V9.5" />
      <path d="M10 20v-5h4v5" />
    </>
  ),
  chevrons: (
    <>
      <path d="M6 9l6-4 6 4" />
      <path d="M6 14l6-4 6 4" />
      <path d="M6 19l6-4 6 4" />
    </>
  ),
  tower: (
    <>
      <path d="M6 20.5V8h12v12.5" />
      <path d="M5 8V4.5h2.5V6h2V4.5h5V6h2V4.5H19V8" />
      <path d="M10.5 20.5v-4a1.5 1.5 0 0 1 3 0v4" />
    </>
  ),
};

const TECH_GLYPH: Record<string, string> = {
  b_soil: "sprout",
  b_compact: "stack",
  b_vat: "helix",
  b_arcology: "dome",
  b_symbiosis: "cycle",
  b_longevity: "heart",
  b_genesis: "seedworld",
  e_modular: "gear",
  e_yards: "gantry",
  e_drill: "drill",
  e_shaping: "terrain",
  e_fusion: "flame",
  e_frames: "frigate",
  e_armor: "plating",
  e_nano: "lattice",
  e_keel: "capital",
  e_fold: "warp",
  p_field: "atom",
  p_sensors: "radar",
  p_compute: "chip",
  p_deflect: "shield",
  p_plasma: "bolt",
  p_fold: "spiral",
  p_phase: "phase",
  p_beam: "beam",
  s_charter: "scroll",
  s_logistics: "crates",
  s_xeno: "speech",
  s_militia: "banner",
  s_culture: "people",
  s_senate: "columns",
  s_keystone: "arch",
  b_hydro: "droplet",
  e_lanes: "lane",
  e_drydock: "dock",
  e_automation: "arm",
  e_platform: "platform",
  e_reactive: "reactive",
  p_ion: "ion",
  p_lattice: "hexgrid",
  p_shield: "skyshield",
  p_institute: "flask",
  s_garrison: "helmet",
  s_civil: "house",
  s_command: "chevrons",
  s_citadel: "tower",
};

export const BRANCH_GLYPH: Record<TechBranch, string> = {
  biology: "leaf",
  engineering: "gear",
  physics: "atom",
  society: "columns",
};

/** A named glyph from the set above. */
export function Glyph({ name, size = 18, strokeWidth = 1.6 }: { name: string; size?: number | undefined; strokeWidth?: number }) {
  return (
    <svg
      className="glyph"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      {G[name] ?? G.boost}
    </svg>
  );
}

/** The glyph for a tech, falling back to its branch's. */
export function TechIcon({ id, branch, size }: { id: string; branch: TechBranch; size?: number | undefined }) {
  return <Glyph name={TECH_GLYPH[id] ?? BRANCH_GLYPH[branch]} size={size} />;
}
