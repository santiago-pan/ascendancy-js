import { speciesLook } from "../../render/palette";

/** A small deterministic random stream from a text, so every species always gets the same emblem. */
function stream(text: string): () => number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  let a = h >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const f = (n: number) => n.toFixed(2);

/**
 * A species' sigil, drawn from its name: a ring, radial blades and a core, with
 * symmetry, shapes and proportions all chosen by the stream. Original artwork, made in code.
 */
export function SpeciesEmblem({ id, size = 48 }: { id: string | null; size?: number }) {
  const color = speciesLook(id).color;
  if (id === null) {
    return (
      <svg className="emblem" width={size} height={size} viewBox="-50 -50 100 100" aria-hidden="true">
        <circle r={44} fill="rgba(8,12,24,0.6)" stroke={color} strokeWidth={2.5} strokeDasharray="6 5" />
        <text y={14} textAnchor="middle" fontSize={40} fontWeight={700} fill={color}>
          ?
        </text>
      </svg>
    );
  }
  const r = stream(id);
  const n = 3 + Math.floor(r() * 5);
  const style = Math.floor(r() * 3);
  const inner = 10 + r() * 8;
  const reach = 30 + r() * 10;
  const width = 0.18 + r() * 0.3;
  const doubleRing = r() > 0.45;
  const orbits = r() > 0.5;
  const coreSides = r() > 0.5 ? n : n * 2;

  const blades: string[] = [];
  for (let k = 0; k < n; k++) {
    const a = (k / n) * Math.PI * 2 - Math.PI / 2;
    const w = (Math.PI / n) * width * 2;
    const p = (angle: number, rad: number) => `${f(Math.cos(angle) * rad)} ${f(Math.sin(angle) * rad)}`;
    if (style === 0) {
      // Petal.
      blades.push(`M ${p(a - w, inner)} Q ${p(a - w * 1.4, reach * 0.8)} ${p(a, reach)} Q ${p(a + w * 1.4, reach * 0.8)} ${p(a + w, inner)} Z`);
    } else if (style === 1) {
      // Blade.
      blades.push(`M ${p(a - w, inner)} L ${p(a, reach)} L ${p(a + w, inner)} Z`);
    } else {
      // Bar with a split tip.
      blades.push(`M ${p(a - w * 0.6, inner)} L ${p(a - w * 0.6, reach)} L ${p(a, reach * 0.86)} L ${p(a + w * 0.6, reach)} L ${p(a + w * 0.6, inner)} Z`);
    }
  }
  const core = Array.from({ length: coreSides }, (_, k) => {
    const a = (k / coreSides) * Math.PI * 2 - Math.PI / 2;
    return `${f(Math.cos(a) * inner * 0.8)},${f(Math.sin(a) * inner * 0.8)}`;
  }).join(" ");

  return (
    <svg className="emblem" width={size} height={size} viewBox="-50 -50 100 100" aria-hidden="true">
      <circle r={45} fill="rgba(8,12,24,0.65)" stroke={color} strokeWidth={2.5} />
      {doubleRing && <circle r={40} fill="none" stroke={color} strokeWidth={0.8} opacity={0.6} />}
      {blades.map((d, i) => (
        <path key={i} d={d} fill={color} opacity={0.88} />
      ))}
      {orbits &&
        Array.from({ length: n }, (_, k) => {
          const a = ((k + 0.5) / n) * Math.PI * 2 - Math.PI / 2;
          return <circle key={k} cx={Math.cos(a) * reach * 0.82} cy={Math.sin(a) * reach * 0.82} r={2.6} fill={color} />;
        })}
      <polygon points={core} fill="rgba(8,12,24,0.9)" stroke={color} strokeWidth={2} />
      <circle r={inner * 0.28} fill={color} />
    </svg>
  );
}
