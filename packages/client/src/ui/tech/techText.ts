import { CONTENT, type Modifier, type Tech, type TechBranch } from "@game/content";
import { formatDelta } from "../colony/HexMap";

export const BRANCH_STYLE: Record<TechBranch, { label: string; color: string }> = {
  biology: { label: "Biology", color: "#7bd389" },
  engineering: { label: "Engineering", color: "#f29e4c" },
  physics: { label: "Physics", color: "#6cb4ff" },
  society: { label: "Society", color: "#c49bff" },
};

export function describeModifier(m: Modifier): string {
  switch (m.type) {
    case "buildingOutput":
      return `${formatDelta(m.bonus)} from every ${CONTENT.buildings[m.building]?.name ?? m.building}`;
    case "buildingHousing":
      return `+${m.housing} housing per ${CONTENT.buildings[m.building]?.name ?? m.building}`;
    case "terrainBuildable":
      return `${CONTENT.terrain[m.terrain].name} can be built on`;
  }
}

/** One line per thing the tech does, for cards and the detail panel. */
export function describeTech(t: Tech): { kind: "building" | "part" | "effect"; text: string }[] {
  return [
    ...t.unlocks.buildings.map((b) => ({ kind: "building" as const, text: CONTENT.buildings[b]?.name ?? b })),
    ...t.unlocks.parts.map((p) => ({ kind: "part" as const, text: CONTENT.parts[p]?.name ?? p })),
    ...t.effects.map((e) => ({ kind: "effect" as const, text: describeModifier(e) })),
  ];
}
