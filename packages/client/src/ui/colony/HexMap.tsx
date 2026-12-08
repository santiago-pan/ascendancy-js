import { type BuildingId, CONTENT, RESOURCE_IDS } from "@game/content";
import type { ColonyYield, QueueItem, Resources, Tile } from "@game/sim";
import { RESOURCE_STYLE, TERRAIN_COLORS, buildingStyle } from "../../render/palette";

const S = 30; // hex radius in SVG units
const SQ3 = Math.sqrt(3);

const centre = (q: number, r: number) => ({ x: S * SQ3 * (q + r / 2), y: S * 1.5 * r });

function hexPoints(cx: number, cy: number, size: number): string {
  return Array.from({ length: 6 }, (_, i) => {
    const a = ((60 * i - 30) * Math.PI) / 180;
    return `${(cx + size * Math.cos(a)).toFixed(2)},${(cy + size * Math.sin(a)).toFixed(2)}`;
  }).join(" ");
}

/** The biggest single resource a building makes, for the small number under its glyph. */
function mainOutput(r: Resources): { value: number; color: string } | null {
  let best: { value: number; color: string } | null = null;
  for (const k of RESOURCE_IDS) {
    if (r[k] > 0 && (!best || r[k] > best.value)) best = { value: r[k], color: RESOURCE_STYLE[k].color };
  }
  return best;
}

export function formatDelta(d: Partial<Resources>): string {
  return RESOURCE_IDS.filter((k) => (d[k] ?? 0) !== 0)
    .map((k) => `${d[k]! > 0 ? "+" : ""}${d[k]} ${RESOURCE_STYLE[k].label}`)
    .join(", ");
}

interface Props {
  radius: number;
  tiles: readonly Tile[];
  yields: ColonyYield | null;
  queue: readonly QueueItem[];
  selected: number | null;
  hovered: number | null;
  brush: BuildingId | null;
  /** For the hovered tile while a brush is active. */
  brushPreview: { ok: boolean; delta: Resources | null } | null;
  onHover(index: number | null): void;
  onClick(index: number): void;
}

export function HexMap(props: Props) {
  const { radius, tiles, yields, queue, selected, hovered, brush, brushPreview } = props;
  const w = S * SQ3 * (2 * radius + 1) + 16;
  const h = S * (3 * radius + 2) + 16;
  const queued = new Map(
    queue.flatMap((q, i) => (q.kind === "building" ? [[q.tile, { ...q, n: i + 1 }] as const] : [])),
  );

  return (
    <svg className="hexmap" viewBox={`${-w / 2} ${-h / 2} ${w} ${h}`} onMouseLeave={() => props.onHover(null)}>
      <defs>
        <pattern id="rough" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
          <rect width="6" height="6" fill={TERRAIN_COLORS.rough} />
          <line x1="0" y1="0" x2="0" y2="6" stroke="#3a3f4b" strokeWidth="2" />
        </pattern>
      </defs>

      {tiles.map((t, i) => {
        const { x, y } = centre(t.q, t.r);
        const terrain = CONTENT.terrain[t.terrain];
        const ty = yields?.tiles[i] ?? null;
        const q = queued.get(i);
        const isHover = hovered === i;
        const showBrush = isHover && brush !== null && brushPreview;
        const stroke = showBrush
          ? brushPreview.ok
            ? "#9cf2b0"
            : "#ff6b6b"
          : selected === i
            ? "#ffffff"
            : isHover
              ? "#a9c8ff"
              : "#0b0f18";

        return (
          <g
            key={i}
            className="hex"
            onMouseEnter={() => props.onHover(i)}
            onClick={() => props.onClick(i)}
            style={{ cursor: brush || t.building || q ? "pointer" : terrain.buildable ? "pointer" : "default" }}
          >
            <polygon
              points={hexPoints(x, y, S - 1)}
              fill={t.terrain === "rough" ? "url(#rough)" : TERRAIN_COLORS[t.terrain]}
              stroke={stroke}
              strokeWidth={selected === i || isHover ? 2.5 : 1.5}
            />

            {t.building && (
              <BuildingGlyph
                x={x}
                y={y}
                id={t.building}
                staffed={ty?.staffed ?? true}
                value={ty ? mainOutput(ty.potential) : null}
              />
            )}

            {!t.building && q && (
              <g opacity={0.75}>
                <circle
                  cx={x}
                  cy={y}
                  r={S * 0.5}
                  fill="none"
                  stroke={buildingStyle(q.building).color}
                  strokeWidth={2}
                  strokeDasharray="4 3"
                />
                <text x={x} y={y + 4} className="glyph-code" fill={buildingStyle(q.building).color}>
                  {buildingStyle(q.building).code}
                </text>
                <text x={x + S * 0.55} y={y - S * 0.45} className="queue-num">
                  {q.n}
                </text>
              </g>
            )}

            {showBrush && !t.building && !q && brushPreview.ok && (
              <circle cx={x} cy={y} r={S * 0.5} fill={buildingStyle(brush).color} opacity={0.45} />
            )}
          </g>
        );
      })}

      {/* Hover delta label drawn last so it sits on top of neighbouring hexes. */}
      {hovered !== null && brush && brushPreview?.ok && brushPreview.delta && (
        <HoverLabel tile={tiles[hovered]!} text={formatDelta(brushPreview.delta) || "no change"} />
      )}
    </svg>
  );
}

function BuildingGlyph(p: { x: number; y: number; id: string; staffed: boolean; value: { value: number; color: string } | null }) {
  const style = buildingStyle(p.id);
  return (
    <g opacity={p.staffed ? 1 : 0.45}>
      <circle cx={p.x} cy={p.y - 3} r={S * 0.48} fill={style.color} stroke="#0b0f18" strokeWidth={1.5} />
      <text x={p.x} y={p.y + 1} className="glyph-code" fill="#0b0f18">
        {style.code}
      </text>
      {p.value && (
        <text x={p.x} y={p.y + S * 0.78} className="glyph-value" fill={p.value.color}>
          {p.value.value}
        </text>
      )}
      {!p.staffed && (
        <text x={p.x} y={p.y + S * 0.78} className="glyph-idle">
          idle
        </text>
      )}
    </g>
  );
}

function HoverLabel({ tile, text }: { tile: Tile; text: string }) {
  const { x, y } = centre(tile.q, tile.r);
  const width = Math.max(60, text.length * 6.2 + 14);
  return (
    <g pointerEvents="none">
      <rect x={x - width / 2} y={y - S - 26} width={width} height={20} rx={4} className="hover-label-bg" />
      <text x={x} y={y - S - 12} className="hover-label">
        {text}
      </text>
    </g>
  );
}
