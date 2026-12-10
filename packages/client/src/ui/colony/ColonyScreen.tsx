import { type BuildingId, CONTENT, RESOURCE_IDS } from "@game/content";
import {
  canSettle,
  type Colony,
  type ColonyYield,
  type Command,
  type GameState,
  type PlanetId,
  BUILDING_UNLOCKED_BY,
  NO_MODIFIERS,
  type Tile,
  buildingAvailable,
  colonyYield,
  commandLimit,
  shipsInService,
  shipsQueued,
  designStats,
  empireModifiers,
  hasShipyard,
  type QueueItem,
  findColony,
  generateSurface,
  freeWorkers,
  placementGain,
  tradeBonus,
  validateCommand,
} from "@game/sim";
import { useEffect, useMemo, useState } from "react";
import { player } from "../../game/knowledge";
import { PLAYER_ID } from "../../game/player";
import { updateSettings, useSettings } from "../../game/settings";
import { RESOURCE_STYLE, STAR_COLORS, buildingStyle, capitalize, empireColor, hex } from "../../render/palette";
import { GlobeMap } from "./GlobeMap";
import { HexMap, formatDelta } from "./HexMap";
import { fmtCycles } from "../../game/calendar";

interface Props {
  /** The preview state: committed game plus this turn's pending orders. */
  game: GameState;
  planetId: PlanetId;
  onCommand(command: Command): void;
  onClose(): void;
}

const BUILDABLE = Object.entries(CONTENT.buildings).filter(([, b]) => b.buildable);

/**
 * A planet's surface. For the player's own colony it's the build screen; for
 * anything else it's a read-only survey.
 */
export function ColonyScreen({ game, planetId, onCommand, onClose }: Props) {
  const planet = game.galaxy.planets[planetId]!;
  const colony = findColony(game, planetId) ?? null;
  const mine = colony?.empireId === PLAYER_ID;
  const ownerEmpire = colony ? game.empires.find((e) => e.id === colony.empireId) : undefined;
  const mods = ownerEmpire ? empireModifiers(ownerEmpire) : NO_MODIFIERS;
  const known = ownerEmpire?.research.known ?? [];
  const surface: Tile[] | null = useMemo(
    () => colony?.tiles ?? generateSurface(game.seed, planet),
    [colony, game.seed, planet],
  );
  const yields = useMemo(() => (colony ? colonyYield(colony, mods) : null), [colony, mods]);

  const [brush, setBrush] = useState<BuildingId | null>(null);
  const [hovered, setHovered] = useState<number | null>(null);
  const [selected, setSelected] = useState<number | null>(null);

  // Esc drops the brush first; only then does the app's handler close the screen.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && (brush !== null || selected !== null)) {
        e.stopImmediatePropagation();
        setBrush(null);
        setSelected(null);
      }
    };
    window.addEventListener("keydown", onKey, { capture: true });
    return () => window.removeEventListener("keydown", onKey, { capture: true });
  }, [brush, selected]);

  const queueCommand = (tile: number, building: BuildingId): Command => ({
    type: "QueueBuilding",
    planetId,
    building,
    tile,
  });

  const brushPreview = useMemo(() => {
    if (!brush || hovered === null || !colony) return null;
    const check = validateCommand(game, PLAYER_ID, queueCommand(hovered, brush));
    if (!check.ok) return { ok: false, delta: null, reason: check.reason };
    return { ok: true, delta: placementGain(colony, hovered, brush, mods), reason: "" };
  }, [brush, hovered, colony, game, mods]);

  const onTileClick = (i: number) => {
    if (mine && brush) {
      const cmd = queueCommand(i, brush);
      if (validateCommand(game, PLAYER_ID, cmd).ok) onCommand(cmd);
      return;
    }
    setSelected(selected === i ? null : i);
  };

  const owner = colony ? game.empires.findIndex((e) => e.id === colony.empireId) : -1;
  const { colonyView } = useSettings();
  const starClass = game.galaxy.systems.find((s) => s.id === planet.systemId)?.starClass ?? "G";
  const radius = colony?.radius ?? (surface ? Math.round((Math.sqrt(12 * surface.length - 3) - 3) / 6) : 0);
  const mapProps = {
    radius,
    tiles: surface ?? [],
    yields,
    queue: colony?.queue ?? [],
    selected,
    hovered,
    brush: mine ? brush : null,
    brushPreview,
    onHover: setHovered,
    onClick: onTileClick,
  };

  return (
    <div className="colony-screen">
      <header className="colony-header panel">
        <button onClick={onClose}>
          ← Back <kbd>Esc</kbd>
        </button>
        <div>
          <div className="brand">{planet.name}</div>
          <div className="muted small">
            {capitalize(planet.size)} {planet.kind === "gas" ? "gas giant" : planet.kind}
            {owner >= 0 && (
              <>
                {" · "}
                <span style={{ color: hex(empireColor(owner)) }}>{game.empires[owner]!.name}</span>
              </>
            )}
            {!colony && surface && " · unsettled"}
          </div>
        </div>
        {colony && yields && <ColonyStats colony={colony} yields={yields} />}
      </header>

      {!surface ? (
        <div className="colony-empty panel">Gas giants have no surface to settle.</div>
      ) : (
        <div className="colony-body">
          <div className="colony-map panel">
            <div className="view-switch" role="group" aria-label="Surface view">
              <button
                className={colonyView === "globe" ? "active" : ""}
                aria-pressed={colonyView === "globe"}
                onClick={() => updateSettings({ colonyView: "globe" })}
              >
                Globe
              </button>
              <button
                className={colonyView === "flat" ? "active" : ""}
                aria-pressed={colonyView === "flat"}
                onClick={() => updateSettings({ colonyView: "flat" })}
              >
                Flat map
              </button>
            </div>
            {colonyView === "globe" ? (
              <GlobeMap
                planet={{
                  kind: planet.kind,
                  seed: planetId,
                  star: STAR_COLORS[starClass],
                  lights: owner >= 0 ? empireColor(owner) : null,
                }}
                {...mapProps}
              />
            ) : (
              <HexMap {...mapProps} />
            )}
            <TerrainLegend />
          </div>

          <aside className="colony-side panel">
            {mine && colony && yields ? (
              <>
                <h3>Build</h3>
                <ul className="build-list">
                  {BUILDABLE.map(([id, b]) => {
                    const available = buildingAvailable(id, known);
                    const needs = BUILDING_UNLOCKED_BY.get(id);
                    return (
                    <li key={id}>
                      <button
                        className={`build-item ${brush === id ? "active" : ""} ${available ? "" : "locked"}`}
                        disabled={!available}
                        title={available ? undefined : `Needs ${CONTENT.techs[needs!]!.name}`}
                        onClick={() => {
                          setBrush(brush === id ? null : id);
                          setSelected(null);
                        }}
                      >
                        <span className="build-glyph" style={{ background: buildingStyle(id).color }}>
                          {buildingStyle(id).code}
                        </span>
                        <span className="build-name">{b.name}</span>
                        <span className="muted small build-cost">
                          {available ? `${b.cost} ind` : `Needs ${CONTENT.techs[needs!]!.name}`}
                        </span>
                        <span className="small build-stats">
                          {formatDelta(b.output) || "No output"}
                          {b.housing > 0 && ` · +${b.housing} housing`}
                          {b.workers > 0 && ` · ${b.workers} worker`}
                        </span>
                        {b.adjacency.length > 0 && (
                          <span className="muted small build-adj">
                            {b.adjacency
                              .map(
                                (a) =>
                                  `${formatDelta(a.bonus)} per adjacent ${CONTENT.buildings[a.neighbor]?.name ?? a.neighbor}`,
                              )
                              .join("; ")}
                          </span>
                        )}
                      </button>
                    </li>
                    );
                  })}
                </ul>
                {brush && (
                  <p className="brush-hint small">
                    {hovered === null || !brushPreview
                      ? `Click a tile to queue a ${CONTENT.buildings[brush]!.name}. Esc to stop.`
                      : brushPreview.ok
                        ? `Here: ${formatDelta(brushPreview.delta!) || "no output"} once staffed.${
                            CONTENT.buildings[brush]!.workers > freeWorkers(colony, mods)
                              ? " No free worker right now: it will need the population to grow, or take a worker from another building."
                              : ""
                          }`
                        : `Can't build here: ${brushPreview.reason}`}
                  </p>
                )}
                <ShipyardPanel game={game} colony={colony} onCommand={onCommand} />
                <QueuePanel
                  game={game}
                  colony={colony}
                  yields={yields}
                  onCancel={(index) => onCommand({ type: "CancelQueued", planetId, index })}
                />
              </>
            ) : (
              <p className="muted small">
                {colony
                  ? "Another empire's colony."
                  : canSettle(planet, player(game))
                    ? "Unsettled. A ship with a colony pod in orbit can settle it."
                    : "Unsettled. Only a species at home in crushing skies could settle a gas giant."}
              </p>
            )}

            {selected !== null && surface[selected] && (
              <TileDetails
                tile={surface[selected]!}
                index={selected}
                yields={yields}
                canDemolish={mine}
                onDemolish={() => {
                  onCommand({ type: "Demolish", planetId, tile: selected });
                  setSelected(null);
                }}
              />
            )}
          </aside>
        </div>
      )}
    </div>
  );
}

function ColonyStats({ colony, yields }: { colony: Colony; yields: ColonyYield }) {
  const growthPct = Math.min(100, Math.round((colony.foodStore / yields.growthCost) * 100));
  const full = colony.population >= yields.housing;
  return (
    <div className="colony-stats">
      <div className="stat">
        <span className="muted small">Population</span>
        <strong>
          {colony.population} / {yields.housing}
        </strong>
        <div className="bar" title={`${colony.foodStore} / ${yields.growthCost} food towards the next point`}>
          <div className="bar-fill" style={{ width: `${growthPct}%`, background: RESOURCE_STYLE.food.color }} />
        </div>
        <span className="muted tiny">{full ? "housing full" : yields.netFood < 0 ? "starving" : `growth ${growthPct}%`}</span>
      </div>
      <div className="stat">
        <span className="muted small">Workers</span>
        <strong>
          {yields.employed} / {yields.jobs}
        </strong>
        <span className="muted tiny">{yields.jobs > yields.employed ? `${yields.jobs - yields.employed} idle jobs` : "all staffed"}</span>
      </div>
      {RESOURCE_IDS.map((k) => (
        <div className="stat" key={k}>
          <span className="small" style={{ color: RESOURCE_STYLE[k].color }}>
            {RESOURCE_STYLE[k].label}
          </span>
          <strong>
            {k === "food" ? `${yields.netFood >= 0 ? "+" : ""}${yields.netFood}` : `+${yields.total[k]}`}
          </strong>
          {k === "food" && <span className="muted tiny">{yields.total.food} − {yields.foodUpkeep} eaten</span>}
        </div>
      ))}
    </div>
  );
}

const SHIP_STYLE = { color: "#8fa8d8", code: "▲" };

function queueItemInfo(game: GameState, colony: Colony, q: QueueItem) {
  if (q.kind === "building") {
    const b = CONTENT.buildings[q.building]!;
    return { name: b.name, cost: b.cost, style: buildingStyle(q.building), key: `b${q.tile}` };
  }
  const empire = game.empires.find((e) => e.id === colony.empireId)!;
  const design = empire.designs.find((d) => d.id === q.design);
  return {
    name: design ? `${design.name} (ship)` : "Unknown ship",
    cost: design ? designStats(design).cost : 0,
    style: SHIP_STYLE,
    key: `s${q.design}`,
  };
}

/** The empire's ship designs, buildable here if the colony has a shipyard. */
function ShipyardPanel({ game, colony, onCommand }: { game: GameState; colony: Colony; onCommand(c: Command): void }) {
  const empire = game.empires.find((e) => e.id === colony.empireId)!;
  const yard = hasShipyard(colony);
  const limit = commandLimit(game, colony.empireId);
  const used = shipsInService(game, colony.empireId) + shipsQueued(game, colony.empireId);
  const full = used >= limit;
  return (
    <>
      <h3>Ships</h3>
      <p className={`small navy-limit${full ? " warn" : " muted"}`} title="Shipyards, dry docks and fleet commands raise the limit">
        Navy {used}/{limit} ships{full ? ": build a dry dock or fleet command to support more" : ""}
      </p>
      {!yard ? (
        <p className="muted small">
          Needs an {CONTENT.buildings[CONTENT.ships.shipyardBuilding]!.name} on this colony to build ships.
        </p>
      ) : (
        <ul className="build-list ship-build-list">
          {empire.designs.map((d) => {
            const s = designStats(d);
            return (
              <li key={d.id}>
                <button
                  className="build-item"
                  disabled={full}
                  onClick={() => onCommand({ type: "QueueShip", planetId: colony.planetId, design: d.id })}
                >
                  <span className="build-glyph" style={{ background: SHIP_STYLE.color }}>
                    {SHIP_STYLE.code}
                  </span>
                  <span className="build-name">{d.name}</span>
                  <span className="muted small build-cost">{s.cost} ind</span>
                  <span className="small build-stats">
                    {s.speed > 0 ? `${s.speed} ly/cycle` : "stays in system"}
                    {s.attack ? ` · attack ${s.attack}` : ""}
                    {s.colonize ? " · colony pod" : ""}
                    {s.sensor ? ` · sensors ${s.sensor}` : ""}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}

function QueuePanel({
  game,
  colony,
  yields,
  onCancel,
}: {
  game: GameState;
  colony: Colony;
  yields: ColonyYield;
  onCancel(i: number): void;
}) {
  const trade = tradeBonus(game, colony.empireId);
  const industry = yields.total.industry + Math.floor((yields.total.industry * trade) / 100);
  let cumulative = -colony.progress;
  return (
    <>
      <h3>Construction queue</h3>
      {trade > 0 && (
        <p className="muted tiny">
          {industry} industry a cycle, with +{trade}% from trade
        </p>
      )}
      {colony.queue.length === 0 ? (
        <p className="muted small">Empty. Industry with nothing to build is lost.</p>
      ) : (
        <ol className="queue">
          {colony.queue.map((q, i) => {
            const info = queueItemInfo(game, colony, q);
            const cost = info.cost;
            cumulative += cost;
            const eta = industry > 0 ? Math.max(1, Math.ceil(cumulative / industry)) : Infinity;
            const pct = i === 0 && cost > 0 ? Math.min(100, Math.round((colony.progress / cost) * 100)) : 0;
            return (
              <li key={`${info.key}-${i}`}>
                <span className="build-glyph small" style={{ background: info.style.color }}>
                  {info.style.code}
                </span>
                <span className="queue-name">
                  {info.name}
                  <div className="bar">
                    <div className="bar-fill" style={{ width: `${pct}%`, background: RESOURCE_STYLE.industry.color }} />
                  </div>
                </span>
                <span className="muted small">{fmtCycles(eta)}</span>
                <button className="link cancel" onClick={() => onCancel(i)} aria-label="Cancel">
                  ×
                </button>
              </li>
            );
          })}
        </ol>
      )}
    </>
  );
}

function TileDetails(p: {
  tile: Tile;
  index: number;
  yields: ColonyYield | null;
  canDemolish: boolean;
  onDemolish(): void;
}) {
  const terrain = CONTENT.terrain[p.tile.terrain];
  const ty = p.yields?.tiles[p.index] ?? null;
  const def = p.tile.building ? CONTENT.buildings[p.tile.building] : null;
  return (
    <section className="tile-details">
      <h3>Tile</h3>
      <div>
        <strong>{terrain.name}</strong> <span className="muted small">{terrain.description}</span>
      </div>
      {def && (
        <>
          <div className="tile-building">
            <span className="build-glyph small" style={{ background: buildingStyle(p.tile.building!).color }}>
              {buildingStyle(p.tile.building!).code}
            </span>
            <strong>{def.name}</strong>
            {ty && !ty.staffed && <span className="idle-tag">idle: no worker</span>}
          </div>
          <p className="muted small">{def.description}</p>
          {ty && (
            <dl className="breakdown">
              <dt>Base</dt>
              <dd>{formatDelta(ty.base) || "—"}</dd>
              <dt>Terrain</dt>
              <dd>{formatDelta(ty.terrain) || "—"}</dd>
              <dt>Adjacency</dt>
              <dd>{formatDelta(ty.adjacency) || "—"}</dd>
              <dt>Producing</dt>
              <dd>{formatDelta(ty.output) || "nothing"}</dd>
            </dl>
          )}
          {p.canDemolish && p.tile.building !== CONTENT.colony.coreBuilding && (
            <button className="danger" onClick={p.onDemolish}>
              Demolish
            </button>
          )}
        </>
      )}
    </section>
  );
}

function TerrainLegend() {
  return (
    <ul className="terrain-legend">
      {Object.entries(CONTENT.terrain).map(([id, t]) => (
        <li key={id} title={t.description}>
          <span className={`terrain-swatch t-${id}`} />
          {t.name}
          {formatDelta(t.bonus) && <span className="muted"> ({formatDelta(t.bonus)})</span>}
        </li>
      ))}
    </ul>
  );
}
