import type { GameState, Planet } from "@game/sim";
import { colorOf, knownColony } from "../game/knowledge";
import { PLANET_COLORS, STAR_CLASS_LABEL, STAR_COLORS, ZONE_LABEL, capitalize, hex } from "../render/palette";

export function StarBadge({ starClass }: { starClass: keyof typeof STAR_COLORS }) {
  return (
    <span className="star-badge">
      <span className="dot" style={{ background: hex(STAR_COLORS[starClass]), color: hex(STAR_COLORS[starClass]) }} />
      {STAR_CLASS_LABEL[starClass]} <span className="muted">· class {starClass}</span>
    </span>
  );
}

/** Who has settled this planet, as far as the player knows. */
export function planetOwner(game: GameState, planetId: number) {
  const colony = knownColony(game, planetId);
  if (!colony) return null;
  const empire = game.empires.find((e) => e.id === colony.empireId)!;
  return { empire, colony, color: colorOf(game, empire.id), home: empire.homePlanetId === planetId };
}

export function PlanetRow({ game, planet }: { game: GameState; planet: Planet }) {
  const owner = planetOwner(game, planet.id);
  return (
    <>
      <span className="planet-dot" style={{ background: hex(PLANET_COLORS[planet.kind]) }} />
      <span className="planet-name">{planet.name}</span>
      <span className="muted">
        {capitalize(planet.size)} {planet.kind === "gas" ? "gas giant" : planet.kind} · {ZONE_LABEL[planet.zone]}
      </span>
      {owner && (
        <span className="home-tag" style={{ borderColor: hex(owner.color), color: hex(owner.color) }}>
          {owner.home ? "Home" : "Colony"} · {owner.colony.population} pop
        </span>
      )}
    </>
  );
}
