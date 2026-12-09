import { useId } from "react";
import { NONE, type SavePreview as Preview, UNSEEN } from "../../game/saves";
import { empireColor, hex } from "../../render/palette";

/**
 * A saved game's cluster from above, as the player knew it: their worlds and
 * other known settlers in empire colours, explored stars lit, the rest faint.
 */
export function SavePreview({ preview, size, detailed = false }: { preview: Preview; size: number; detailed?: boolean }) {
  const glow = useId();
  const { stars, lanes, home } = preview;
  const at = (i: number) => stars[i] ?? [50, 50, UNSEEN];
  return (
    <svg className="save-preview" width={size} height={size} viewBox="-8 -8 116 116" aria-hidden="true">
      <defs>
        <radialGradient id={glow}>
          <stop offset="0" stopColor="#fff" stopOpacity="0.55" />
          <stop offset="1" stopColor="#fff" stopOpacity="0" />
        </radialGradient>
      </defs>
      {lanes.map(([a, b]) => {
        const [x1, y1, o1] = at(a);
        const [x2, y2, o2] = at(b);
        const lit = o1 !== UNSEEN && o2 !== UNSEEN;
        return (
          <line
            key={`${a}-${b}`}
            x1={x1}
            y1={y1}
            x2={x2}
            y2={y2}
            stroke={lit ? "rgba(150,180,255,0.32)" : "rgba(150,180,255,0.12)"}
            strokeWidth={detailed ? 0.5 : 0.8}
            strokeDasharray={lit ? undefined : "1.5 1.5"}
          />
        );
      })}
      {stars.map(([x, y, owner], i) => {
        if (owner === UNSEEN) return <circle key={i} cx={x} cy={y} r={detailed ? 0.7 : 1} fill="rgba(170,185,220,0.28)" />;
        if (owner === NONE) return <circle key={i} cx={x} cy={y} r={detailed ? 1.1 : 1.5} fill="rgba(225,232,255,0.8)" />;
        const color = hex(empireColor(owner));
        return (
          <g key={i}>
            <circle cx={x} cy={y} r={detailed ? 6 : 8} fill={color} opacity={0.22} />
            <circle cx={x} cy={y} r={detailed ? 1.9 : 2.6} fill={color} />
          </g>
        );
      })}
      {stars[home] && (
        <g>
          <circle cx={at(home)[0]} cy={at(home)[1]} r={detailed ? 9 : 11} fill={`url(#${glow})`} opacity={0.5} />
          <circle cx={at(home)[0]} cy={at(home)[1]} r={detailed ? 4 : 5.5} fill="none" stroke="#fff" strokeOpacity={0.85} strokeWidth={detailed ? 0.6 : 1} />
        </g>
      )}
    </svg>
  );
}
