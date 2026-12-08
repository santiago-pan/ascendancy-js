import { type BuildingId, CONTENT, RESOURCE_IDS } from "@game/content";
import type { ColonyYield, PlanetKind, QueueItem, Resources, Tile } from "@game/sim";
import { useEffect, useMemo, useRef } from "react";
import { type GlobeTile, PlanetGlobe } from "../../render/PlanetGlobe";
import { RESOURCE_STYLE, TERRAIN_COLORS, buildingStyle } from "../../render/palette";
import { formatDelta } from "./HexMap";

interface Props {
  planet: { kind: PlanetKind; seed: number; star: number; lights: number | null };
  radius: number;
  tiles: readonly Tile[];
  yields: ColonyYield | null;
  queue: readonly QueueItem[];
  selected: number | null;
  hovered: number | null;
  brush: BuildingId | null;
  brushPreview: { ok: boolean; delta: Resources | null } | null;
  onHover(index: number | null): void;
  onClick(index: number): void;
}

function mainOutput(r: Resources): { value: number; color: string } | null {
  let best: { value: number; color: string } | null = null;
  for (const k of RESOURCE_IDS) {
    if (r[k] > 0 && (!best || r[k] > best.value)) best = { value: r[k], color: RESOURCE_STYLE[k].color };
  }
  return best;
}

/** The colony's surface on its turning globe. Same tiles and clicks as the flat map. */
export function GlobeMap(props: Props) {
  const { planet, radius, tiles, yields, queue, selected, hovered, brush, brushPreview } = props;
  const box = useRef<HTMLDivElement>(null);
  const globe = useRef<PlanetGlobe | null>(null);
  const latest = useRef(props);
  latest.current = props;

  useEffect(() => {
    const g = new PlanetGlobe(
      box.current!,
      { ...planet, radius },
      {
        onHover: (i) => latest.current.onHover(i),
        onClick: (i) => latest.current.onClick(i),
      },
    );
    globe.current = g;
    return () => {
      g.dispose();
      globe.current = null;
    };
    // The world itself only changes with another planet.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [planet.kind, planet.seed, planet.star, planet.lights, radius]);

  const specs = useMemo<GlobeTile[]>(() => {
    const queued = new Map(queue.flatMap((q, i) => (q.kind === "building" ? [[q.tile, { id: q.building, n: i + 1 }] as const] : [])));
    return tiles.map((t, i) => {
      const terrain = CONTENT.terrain[t.terrain]!;
      const ty = yields?.tiles[i] ?? null;
      const q = queued.get(i);
      return {
        q: t.q,
        r: t.r,
        terrain: TERRAIN_COLORS[t.terrain],
        buildable: terrain.buildable,
        special: t.terrain !== "plain",
        building: t.building
          ? {
              id: t.building,
              ...buildingStyle(t.building),
              staffed: ty?.staffed ?? true,
              value: ty ? mainOutput(ty.potential) : null,
            }
          : null,
        queued: !t.building && q ? { id: q.id, ...buildingStyle(q.id), n: q.n } : null,
      };
    });
  }, [tiles, yields, queue]);

  useEffect(() => {
    globe.current?.setTiles(specs);
  }, [specs, planet.kind, planet.seed, planet.star, planet.lights, radius]);

  useEffect(() => {
    const tile = hovered !== null ? tiles[hovered] : undefined;
    const showBrush = brush !== null && brushPreview !== null && tile !== undefined;
    const terrain = tile ? CONTENT.terrain[tile.terrain]! : null;
    let label: string | null = null;
    if (showBrush && brushPreview.ok) label = brushPreview.delta ? formatDelta(brushPreview.delta) || "no change" : null;
    else if (!brush && tile && terrain && !tile.building) label = terrain.name;
    globe.current?.setHighlight({
      hovered,
      selected,
      brush: showBrush ? { color: buildingStyle(brush).color, ok: brushPreview.ok } : null,
      label,
    });
  }, [hovered, selected, brush, brushPreview, tiles, specs]);

  return (
    <div className="globe-map">
      <div className="globe-canvas" ref={box} />
      <button className="globe-recentre" onClick={() => globe.current?.recentre()} title="Turn the settled side back to face you">
        Recentre
      </button>
      <div className="globe-hint muted tiny">Drag to turn · Scroll to zoom</div>
    </div>
  );
}
