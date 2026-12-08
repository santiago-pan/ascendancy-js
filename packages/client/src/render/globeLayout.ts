import * as THREE from "three";

/** Laying a colony's flat hex surface over the face of its globe. */

export const SQ3 = Math.sqrt(3);

/** How far across the globe the tiles reach, in radians from the centre of the face. */
export function capAngle(radius: number): number {
  return Math.min(1.25, 0.32 + 0.2 * radius);
}

/** Maps a point on the flat hex layout (hex circumradius 1, y down) onto the unit sphere, centred on +Z. */
export function projector(radius: number): (x: number, y: number, out?: THREE.Vector3) => THREE.Vector3 {
  const extent = SQ3 * radius + 1;
  const k = capAngle(radius) / extent;
  return (x, y, out = new THREE.Vector3()) => {
    const d = Math.hypot(x, y);
    const theta = d * k;
    const s = d > 1e-9 ? Math.sin(theta) / d : k;
    return out.set(x * s, -y * s, Math.cos(theta));
  };
}
