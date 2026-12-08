import * as THREE from "three";

let glow: THREE.Texture | undefined;
let ring: THREE.Texture | undefined;
let fleet: THREE.Texture | undefined;

function canvasTexture(size: number, draw: (ctx: CanvasRenderingContext2D, size: number) => void): THREE.Texture {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("2D canvas unavailable");
  draw(ctx, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Soft radial glow, white; tint it with the sprite material's color. Shared. */
export function glowTexture(): THREE.Texture {
  glow ??= canvasTexture(128, (ctx, s) => {
    const g = ctx.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
    g.addColorStop(0, "rgba(255,255,255,1)");
    g.addColorStop(0.15, "rgba(255,255,255,0.8)");
    g.addColorStop(0.4, "rgba(255,255,255,0.18)");
    g.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, s, s);
  });
  return glow;
}

/** Thin ring, white; used for selection and home markers. Shared. */
export function ringTexture(): THREE.Texture {
  ring ??= canvasTexture(128, (ctx, s) => {
    ctx.strokeStyle = "white";
    ctx.lineWidth = s * 0.06;
    ctx.beginPath();
    ctx.arc(s / 2, s / 2, s * 0.42, 0, Math.PI * 2);
    ctx.stroke();
  });
  return ring;
}

/** A filled chevron with a dark outline, white; tint it per empire. Shared. */
export function fleetTexture(): THREE.Texture {
  fleet ??= canvasTexture(64, (ctx, s) => {
    ctx.beginPath();
    ctx.moveTo(s * 0.5, s * 0.12);
    ctx.lineTo(s * 0.86, s * 0.84);
    ctx.lineTo(s * 0.5, s * 0.66);
    ctx.lineTo(s * 0.14, s * 0.84);
    ctx.closePath();
    ctx.fillStyle = "white";
    ctx.strokeStyle = "rgba(0,0,0,0.85)";
    ctx.lineWidth = s * 0.07;
    ctx.stroke();
    ctx.fill();
  });
  return fleet;
}

/** Background starfield on a large sphere. Deterministic so it doesn't flicker between views. */
export function makeStarfield(radius: number, count = 2500): THREE.Points {
  const positions = new Float32Array(count * 3);
  const colors = new Float32Array(count * 3);
  let seed = 1234567;
  const rand = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 0x1_0000_0000;
  };
  for (let i = 0; i < count; i++) {
    const u = rand() * 2 - 1;
    const theta = rand() * Math.PI * 2;
    const r = Math.sqrt(1 - u * u);
    positions.set([radius * r * Math.cos(theta), radius * u, radius * r * Math.sin(theta)], i * 3);
    const b = 0.35 + rand() * 0.65;
    const tint = rand();
    colors.set([b * (tint > 0.8 ? 0.8 : 1), b * 0.9, b * (tint < 0.2 ? 0.8 : 1)], i * 3);
  }
  const geom = new THREE.BufferGeometry();
  geom.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geom.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  const mat = new THREE.PointsMaterial({ size: 1.6, sizeAttenuation: false, vertexColors: true, depthWrite: false });
  return new THREE.Points(geom, mat);
}
