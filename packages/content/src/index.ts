import ai from "./data/ai.json";
import buildings from "./data/buildings.json";
import colony from "./data/colony.json";
import difficulty from "./data/difficulty.json";
import diplomacy from "./data/diplomacy.json";
import events from "./data/events.json";
import combat from "./data/combat.json";
import galaxy from "./data/galaxy.json";
import parts from "./data/parts.json";
import ships from "./data/ships.json";
import species from "./data/species.json";
import surfaces from "./data/surfaces.json";
import techs from "./data/techs.json";
import terrain from "./data/terrain.json";
import victory from "./data/victory.json";
import { type Content, ContentSchema, validateReferences } from "./schema";

export * from "./schema";

/** Parse and check raw content. Throws with every problem listed. */
export function loadContent(raw: unknown): Content {
  const parsed = ContentSchema.safeParse(raw);
  if (!parsed.success) throw new Error(`Invalid content:\n${parsed.error.message}`);
  const problems = validateReferences(parsed.data);
  if (problems.length > 0) throw new Error(`Invalid content:\n- ${problems.join("\n- ")}`);
  return parsed.data;
}

/** The game's content, validated once at load. Treat as read-only. */
export const CONTENT: Content = loadContent({
  ai,
  diplomacy,
  species,
  galaxy,
  terrain,
  surfaces,
  buildings,
  colony,
  techs,
  parts,
  ships,
  combat,
  victory,
  difficulty,
  events,
});
