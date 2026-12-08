import type { PlanetKind } from "@game/sim";
import * as THREE from "three";

/*
 * Procedural materials: every planet, star and nebula is drawn from noise, so
 * there are no texture files. All original; see CREDITS.md.
 */

/** Hash-based 3D value noise and fractal sum. Inputs should stay small (|p| < ~200) for precision. */
const NOISE = /* glsl */ `
float hash3(vec3 p) {
  return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453123);
}
float vnoise(vec3 p) {
  vec3 i = floor(p);
  vec3 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float a = hash3(i);
  float b = hash3(i + vec3(1.0, 0.0, 0.0));
  float c = hash3(i + vec3(0.0, 1.0, 0.0));
  float d = hash3(i + vec3(1.0, 1.0, 0.0));
  float e = hash3(i + vec3(0.0, 0.0, 1.0));
  float g = hash3(i + vec3(1.0, 0.0, 1.0));
  float h = hash3(i + vec3(0.0, 1.0, 1.0));
  float k = hash3(i + vec3(1.0, 1.0, 1.0));
  return mix(mix(mix(a, b, f.x), mix(c, d, f.x), f.y), mix(mix(e, g, f.x), mix(h, k, f.x), f.y), f.z);
}
float fbm(vec3 p) {
  float sum = 0.0;
  float amp = 0.5;
  for (int i = 0; i < 5; i++) {
    sum += amp * vnoise(p);
    p = p * 2.03 + vec3(1.7, 9.2, 3.1);
    amp *= 0.5;
  }
  return sum / 0.96875;
}
`;

const SURFACE_VERTEX = /* glsl */ `
varying vec3 vObj;
varying vec3 vNormalW;
varying vec3 vPosW;
void main() {
  vObj = position;
  vec4 world = modelMatrix * vec4(position, 1.0);
  vPosW = world.xyz;
  vNormalW = normalize(mat3(modelMatrix) * normal);
  gl_Position = projectionMatrix * viewMatrix * world;
}
`;

/** How each kind of planet looks. Colours are sRGB hex. */
interface PlanetLook {
  low: number;
  mid: number;
  high: number;
  /** Height below which there's liquid (0 for none). */
  water?: number;
  waterColor?: number;
  /** How far ice caps reach from the poles, 0..1. */
  ice?: number;
  clouds?: number;
  bands?: boolean;
  /** Glowing cracks. */
  lava?: number;
  /** Rim glow colour, if it has an atmosphere. */
  atmosphere?: number;
}

export const PLANET_LOOKS: Record<PlanetKind, PlanetLook> = {
  terran: { low: 0x2f6b3a, mid: 0x6b8f48, high: 0x9c8a6a, water: 0.47, waterColor: 0x1f4f9a, ice: 0.12, clouds: 0.55, atmosphere: 0x6fa8ff },
  ocean: { low: 0x3f7a4a, mid: 0x9aa36a, high: 0xc9c2a0, water: 0.62, waterColor: 0x1c5bb5, ice: 0.1, clouds: 0.6, atmosphere: 0x7fb8ff },
  jungle: { low: 0x1d4f24, mid: 0x2f7a2e, high: 0x6d8a3a, water: 0.35, waterColor: 0x22566e, clouds: 0.7, atmosphere: 0x8fd6a0 },
  arid: { low: 0x7a5a36, mid: 0xb9925a, high: 0xd8c08f, water: 0.25, waterColor: 0x2c5f7a, clouds: 0.2, atmosphere: 0xe0b98a },
  desert: { low: 0xb98a4e, mid: 0xd9b36c, high: 0xf0dca8, clouds: 0.05, atmosphere: 0xf2cf94 },
  tundra: { low: 0x5d6f68, mid: 0x9fb4b8, high: 0xdde6e8, water: 0.3, waterColor: 0x2f5470, ice: 0.35, clouds: 0.35, atmosphere: 0xb8d4ff },
  ice: { low: 0x9fbcd6, mid: 0xd4e6f5, high: 0xffffff, ice: 0.6, clouds: 0.25, atmosphere: 0xd6ecff },
  barren: { low: 0x4e4a46, mid: 0x8a8580, high: 0xb5b0a8 },
  volcanic: { low: 0x1c1412, mid: 0x4a2a20, high: 0x7a3a24, lava: 1, clouds: 0.15, atmosphere: 0xff7a4d },
  toxic: { low: 0x4f5e1c, mid: 0x9bb83a, high: 0xd8e07a, water: 0.4, waterColor: 0x6f8a1a, clouds: 0.5, atmosphere: 0xc8e65a },
  gas: { low: 0x8a5e3e, mid: 0xc9a27e, high: 0xf0e0c0, bands: true, atmosphere: 0xf0d2a8 },
};

const PLANET_FRAGMENT = /* glsl */ `
uniform vec3 uLow;
uniform vec3 uMid;
uniform vec3 uHigh;
uniform vec3 uWaterColor;
uniform vec3 uAtmo;
uniform vec3 uStar;
uniform vec3 uLights;
uniform float uSeed;
uniform float uWater;
uniform float uIce;
uniform float uClouds;
uniform float uBands;
uniform float uLava;
uniform float uLit;
uniform float uTime;
uniform float uDetail;
varying vec3 vObj;
varying vec3 vNormalW;
varying vec3 vPosW;
${NOISE}
void main() {
  vec3 p = normalize(vObj);
  bool close = uDetail > 0.0;
  vec3 sp = p * 2.2 + vec3(uSeed);
  float h = fbm(sp);
  vec3 col;
  float wet = 0.0;
  vec3 glow = vec3(0.0);
  if (uBands > 0.5) {
    float t = p.y * 7.0 + (fbm(sp * 1.6) - 0.5) * 2.4;
    col = mix(uLow, uMid, 0.5 + 0.5 * sin(t * 2.6));
    col = mix(col, uHigh, smoothstep(0.55, 0.85, fbm(sp * 2.5 + vec3(uTime * 0.015, 0.0, 0.0))));
  } else {
    col = mix(uLow, uMid, smoothstep(0.3, 0.5, h));
    col = mix(col, uHigh, smoothstep(0.52, 0.72, h));
    // A soft shoreline: a hard switch between land and sea shows as jagged steps up close.
    float edge = close ? 0.006 : 0.002;
    wet = uWater > 0.0 ? 1.0 - smoothstep(uWater - edge, uWater + edge, h) : 0.0;
    vec3 sea = mix(uWaterColor * 0.6, uWaterColor, smoothstep(uWater - 0.2, uWater, h));
    col = mix(col, sea, wet);
    float lat = abs(p.y) + (h - 0.5) * 0.35;
    col = mix(col, vec3(0.93, 0.96, 1.0), smoothstep(1.0 - uIce, 1.04 - uIce, lat) * step(0.001, uIce));
    float crack = 1.0 - smoothstep(0.0, 0.025, abs(h - 0.5));
    glow += vec3(1.0, 0.38, 0.08) * crack * uLava * 1.6;
  }
  // Seen up close: finer ground detail and relief lighting.
  float landMask = (1.0 - wet) * (1.0 - uBands);
  float fine = close ? fbm(sp * 6.0 + vec3(4.1)) : 0.5;
  if (close) col *= mix(1.0, 0.8 + 0.4 * fine, landMask);
  float cloud = smoothstep(0.55, 0.78, fbm(p * 3.1 + vec3(uSeed * 1.3 + uTime * 0.01, 0.0, 0.0))) * uClouds;
  col = mix(col, vec3(1.0), cloud * 0.85);

  vec3 N = normalize(vNormalW);
  // Screen-space derivatives are only defined outside per-pixel branches, so take them first.
  float H = (h + fine * 0.35) * uDetail * landMask;
  vec3 dpdx = dFdx(vPosW);
  vec3 dpdy = dFdy(vPosW);
  float dhdx = dFdx(H);
  float dhdy = dFdy(H);
  if (close) {
    vec3 r1 = cross(dpdy, N);
    vec3 r2 = cross(N, dpdx);
    float det = dot(dpdx, r1);
    vec3 grad = sign(det) * (dhdx * r1 + dhdy * r2);
    vec3 bumped = normalize(abs(det) * N - grad);
    N = normalize(mix(N, bumped, 1.0 - cloud));
  }
  vec3 L = normalize(-vPosW);
  vec3 V = normalize(cameraPosition - vPosW);
  float ndl = dot(N, L);
  float day = smoothstep(-0.12, 0.25, ndl);
  vec3 lit = col * (0.05 + 1.15 * max(ndl, 0.0)) * uStar;
  // Sunlight glinting off water; tighter up close, where a broad glint looks like a smudge.
  float glint = max(dot(reflect(-L, N), V), 0.0);
  float shine = close ? pow(glint, 260.0) * 0.45 : pow(glint, 40.0) * 0.5;
  lit += uStar * shine * wet * (1.0 - cloud);
  float rim = pow(1.0 - max(dot(N, V), 0.0), 3.0);
  lit += uAtmo * rim * (0.15 + 0.85 * day) * 0.7;

  // Settled worlds light up on their night side.
  float town = close
    ? step(0.8, hash3(floor(p * 260.0 + uSeed))) * smoothstep(0.45, 0.7, vnoise(p * 18.0 + uSeed))
    : step(0.82, hash3(floor(p * 70.0 + uSeed)));
  float city = town * smoothstep(0.42, 0.6, h) * (1.0 - wet) * (1.0 - cloud);
  lit += uLights * city * (1.0 - day) * uLit * 1.4;
  gl_FragColor = vec4(lit + glow * (0.4 + 0.6 * (1.0 - day)), 1.0);
  #include <colorspace_fragment>
}
`;

const color = (c: number) => new THREE.Color(c);

/**
 * A planet's surface. `seed` varies the terrain between planets of a kind;
 * `lights`, when set, is the owner's colour for city lights on the night side.
 */
export function planetMaterial(
  kind: PlanetKind,
  seed: number,
  star: number,
  lights: number | null,
  /** Relief height for close-up views, as a fraction of the radius; 0 for distant ones. */
  detail = 0,
): THREE.ShaderMaterial {
  const look = PLANET_LOOKS[kind];
  return new THREE.ShaderMaterial({
    vertexShader: SURFACE_VERTEX,
    fragmentShader: PLANET_FRAGMENT,
    uniforms: {
      uLow: { value: color(look.low) },
      uMid: { value: color(look.mid) },
      uHigh: { value: color(look.high) },
      uWaterColor: { value: color(look.waterColor ?? 0x000000) },
      uAtmo: { value: look.atmosphere !== undefined ? color(look.atmosphere) : new THREE.Color(0, 0, 0) },
      uStar: { value: color(star).lerp(new THREE.Color(1, 1, 1), 0.55) },
      uLights: { value: color(lights ?? 0xffd9a0).lerp(new THREE.Color(1, 0.85, 0.6), 0.5) },
      uSeed: { value: (seed % 97) * 1.37 },
      uWater: { value: look.water ?? 0 },
      uIce: { value: look.ice ?? 0 },
      uClouds: { value: look.clouds ?? 0 },
      uBands: { value: look.bands ? 1 : 0 },
      uLava: { value: look.lava ?? 0 },
      uLit: { value: lights !== null ? 1 : 0 },
      uTime: { value: 0 },
      uDetail: { value: detail },
    },
  });
}

const ATMO_FRAGMENT = /* glsl */ `
uniform vec3 uAtmo;
varying vec3 vObj;
varying vec3 vNormalW;
varying vec3 vPosW;
void main() {
  vec3 N = normalize(vNormalW);
  vec3 V = normalize(cameraPosition - vPosW);
  vec3 L = normalize(-vPosW);
  float edge = pow(1.0 - abs(dot(N, V)), 2.5);
  float day = smoothstep(-0.3, 0.4, dot(N, L));
  gl_FragColor = vec4(uAtmo * edge * (0.25 + 0.75 * day), edge);
  #include <colorspace_fragment>
}
`;

/** A thin glowing shell, drawn just outside a planet with an atmosphere. */
export function atmosphereMaterial(kind: PlanetKind): THREE.ShaderMaterial | null {
  const look = PLANET_LOOKS[kind];
  if (look.atmosphere === undefined) return null;
  return new THREE.ShaderMaterial({
    vertexShader: SURFACE_VERTEX,
    fragmentShader: ATMO_FRAGMENT,
    uniforms: { uAtmo: { value: color(look.atmosphere) } },
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
}

const STAR_FRAGMENT = /* glsl */ `
uniform vec3 uColor;
uniform float uTime;
varying vec3 vObj;
varying vec3 vNormalW;
varying vec3 vPosW;
${NOISE}
void main() {
  vec3 p = normalize(vObj);
  float cells = fbm(p * 5.0 + vec3(0.0, uTime * 0.04, uTime * 0.03));
  float spots = smoothstep(0.62, 0.72, fbm(p * 2.0 + vec3(uTime * 0.01)));
  vec3 N = normalize(vNormalW);
  vec3 V = normalize(cameraPosition - vPosW);
  float limb = mix(0.55, 1.0, pow(max(dot(N, V), 0.0), 0.5));
  vec3 hot = mix(uColor, vec3(1.0), 0.45);
  vec3 col = mix(uColor * 0.8, hot, cells) * limb * (1.0 - spots * 0.35);
  gl_FragColor = vec4(col * 1.25, 1.0);
  #include <colorspace_fragment>
}
`;

/** A star's churning surface. */
export function starMaterial(star: number): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    vertexShader: SURFACE_VERTEX,
    fragmentShader: STAR_FRAGMENT,
    uniforms: { uColor: { value: color(star) }, uTime: { value: 0 } },
  });
}

const NEBULA_VERTEX = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = normalize(position);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const NEBULA_FRAGMENT = /* glsl */ `
uniform vec3 uA;
uniform vec3 uB;
uniform float uSeed;
uniform float uStrength;
varying vec3 vDir;
${NOISE}
void main() {
  vec3 d = normalize(vDir);
  float cloud = fbm(d * 2.2 + vec3(uSeed));
  float tint = fbm(d * 3.7 + vec3(uSeed * 0.7 + 11.0));
  float dust = fbm(d * 7.0 + vec3(uSeed + 31.0));
  float body = smoothstep(0.42, 0.82, cloud) * (0.55 + 0.45 * dust);
  vec3 col = mix(uA, uB, smoothstep(0.3, 0.7, tint)) * body * uStrength;
  gl_FragColor = vec4(col, 1.0);
  #include <colorspace_fragment>
}
`;

/** Colour pairs for the background nebula; a cluster's seed picks one. */
const NEBULA_PALETTES: readonly [number, number][] = [
  [0x1b2a6b, 0x5a1d6b],
  [0x12405a, 0x2d1b5e],
  [0x4a1838, 0x1a2e66],
  [0x0f4a46, 0x3a2266],
  [0x5a2a14, 0x2a1a5a],
];

/** A faint nebula on a sphere around the scene, the same for a given seed everywhere in a game. */
export function makeNebula(radius: number, seed: number): THREE.Mesh {
  const [a, b] = NEBULA_PALETTES[seed % NEBULA_PALETTES.length]!;
  const mesh = new THREE.Mesh(
    new THREE.SphereGeometry(radius, 48, 32),
    new THREE.ShaderMaterial({
      vertexShader: NEBULA_VERTEX,
      fragmentShader: NEBULA_FRAGMENT,
      uniforms: { uA: { value: color(a) }, uB: { value: color(b) }, uSeed: { value: (seed % 89) * 0.77 }, uStrength: { value: 0.55 } },
      side: THREE.BackSide,
      depthWrite: false,
    }),
  );
  mesh.renderOrder = -1;
  return mesh;
}

/** A stable number from a string, for seeding the visuals. */
export function visualSeed(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return h >>> 0;
}
