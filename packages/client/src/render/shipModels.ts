import { CONTENT } from "@game/content";
import type { ShipDesign } from "@game/sim";
import * as THREE from "three";
import { glowTexture } from "./textures";

/** What a ship is for, as its silhouette shows it. */
export type ShipRole = "warship" | "colony" | "scout" | "troop" | "hauler";

/** Enough about a design to draw it. */
export interface ShipLook {
  hull: string;
  role: ShipRole;
  /** Weapons carried: a turret each, as many as the hull has room to show. */
  guns: number;
  /** Has an engine that reaches the lanes. Without one the ship is stubbier and its engines are dark. */
  drive: boolean;
}

/** A design's look, from its hull and parts. Settlers and troops show first, then sensors, then guns. */
export function shipLook(design: Pick<ShipDesign, "hull" | "parts">): ShipLook {
  const parts = design.parts.map((id) => CONTENT.parts[id]).filter((p) => p !== undefined);
  const guns = parts.filter((p) => p.category === "weapon").length;
  const ability = (a: string) => parts.some((p) => p.category === "special" && p.ability === a);
  const role: ShipRole = ability("colonize")
    ? "colony"
    : ability("troops")
      ? "troop"
      : ability("sensor")
        ? "scout"
        : guns > 0
          ? "warship"
          : "hauler";
  return { hull: design.hull, role, guns, drive: parts.some((p) => p.category === "drive") };
}

/** Length of each hull's model, nose to engines, in model units. */
export const HULL_LENGTH: Record<string, number> = { hull_small: 2.3, hull_medium: 3.5, hull_large: 6 };

/**
 * A ship built from simple solids, nose along +x: a dart for small hulls, a
 * frigate with side pods for medium, a long capital ship with a tower for
 * large. Hull plates are grey-blue with the empire's colour in the trim. The
 * role adds to that: gun turrets on warships, a habitat ring on colony ships,
 * a sensor dish and fins on scouts, cargo pods on troop ships.
 */
export function shipModel(look: ShipLook | string, color: number): THREE.Group {
  const { hull, role, guns, drive } = typeof look === "string" ? { hull: look, role: "warship" as const, guns: 0, drive: true } : look;
  const g = new THREE.Group();
  const plate = new THREE.MeshStandardMaterial({
    color: new THREE.Color(0x8d97ab).lerp(new THREE.Color(color), 0.18),
    metalness: 0.65,
    roughness: 0.38,
  });
  const dark = new THREE.MeshStandardMaterial({ color: 0x3a4152, metalness: 0.5, roughness: 0.6 });
  const trim = new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 0.55, metalness: 0.3, roughness: 0.4 });
  const add = (geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number, rot?: [number, number, number]) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    if (rot) m.rotation.set(...rot);
    g.add(m);
    return m;
  };
  const cone = (r: number, h: number, sides = 6) => {
    const c = new THREE.ConeGeometry(r, h, sides);
    c.rotateZ(-Math.PI / 2); // point along +x
    return c;
  };
  const cyl = (r: number, h: number, sides = 10) => {
    const c = new THREE.CylinderGeometry(r, r, h, sides);
    c.rotateZ(Math.PI / 2);
    return c;
  };
  const engines: [number, number, number, number][] = [];
  /** Where turrets can sit on the spine, front first, and how high the deck is. */
  let mounts: number[] = [];
  let deck = 0;
  /** Half the hull's width and its middle, for the role's additions. */
  let beam = 0;
  let middle = 0;
  let scale = 1;

  if (hull === "hull_large") {
    add(new THREE.BoxGeometry(4.2, 0.75, 1.3), plate, 0, 0, 0);
    add(cone(0.75, 1.8, 4), plate, 2.95, 0, 0, [Math.PI / 4, 0, 0]);
    add(new THREE.BoxGeometry(3.4, 0.35, 1.9), dark, -0.3, -0.3, 0);
    add(new THREE.BoxGeometry(1.1, 0.9, 0.6), plate, -0.9, 0.75, 0);
    add(new THREE.BoxGeometry(0.6, 0.35, 0.9), dark, -0.7, 1.3, 0);
    add(new THREE.BoxGeometry(3.6, 0.08, 0.08), trim, 0.1, 0.4, 0.66);
    add(new THREE.BoxGeometry(3.6, 0.08, 0.08), trim, 0.1, 0.4, -0.66);
    for (const z of [-0.95, 0.95]) add(cyl(0.32, 2.6), plate, -0.9, -0.1, z);
    engines.push([-2.25, 0, 0, 0.75], [-2.25, -0.1, 0.95, 0.5], [-2.25, -0.1, -0.95, 0.5]);
    mounts = [1.55, 0.6, -0.15, 1.95];
    deck = 0.38;
    beam = 0.95;
    middle = 0.2;
    scale = 1;
  } else if (hull === "hull_medium") {
    add(new THREE.BoxGeometry(2.3, 0.45, 0.75), plate, 0, 0, 0);
    add(cone(0.42, 1.2, 4), plate, 1.75, 0, 0, [Math.PI / 4, 0, 0]);
    add(new THREE.BoxGeometry(0.7, 0.4, 0.45), dark, -0.3, 0.38, 0);
    for (const z of [-0.62, 0.62]) {
      add(cyl(0.2, 1.7), plate, -0.35, -0.05, z);
      add(new THREE.BoxGeometry(1.2, 0.06, 0.06), trim, -0.2, 0.12, z);
    }
    add(new THREE.BoxGeometry(1.8, 0.06, 0.06), trim, 0.2, 0.25, 0);
    engines.push([-1.25, 0, 0, 0.45], [-1.25, -0.05, 0.62, 0.35], [-1.25, -0.05, -0.62, 0.35]);
    mounts = [0.75, 0.3];
    deck = 0.23;
    beam = 0.62;
    middle = 0;
  } else {
    add(cone(0.3, 1.7, 5), plate, 0.25, 0, 0);
    add(new THREE.BoxGeometry(0.75, 0.06, 1.5), dark, -0.25, -0.05, 0);
    add(new THREE.BoxGeometry(0.5, 0.07, 1.25), trim, -0.2, -0.01, 0);
    add(new THREE.BoxGeometry(0.4, 0.38, 0.05), plate, -0.4, 0.2, 0);
    engines.push([-0.65, 0, 0, 0.35]);
    mounts = [0.35];
    deck = 0.12;
    beam = 0.75;
    middle = -0.1;
  }

  // What the ship is for.
  if (role === "warship") {
    for (const x of mounts.slice(0, Math.max(1, guns))) {
      add(new THREE.CylinderGeometry(0.17 * (hull === "hull_small" ? 0.7 : 1), 0.2, 0.14, 8), dark, x, deck + 0.07, 0);
      for (const z of hull === "hull_small" ? [0] : [-0.06, 0.06]) add(cyl(0.035, 0.5, 6), dark, x + 0.27, deck + 0.1, z);
    }
  } else if (role === "colony") {
    // A habitat ring round the middle, its windows lit.
    const ring = add(new THREE.TorusGeometry(beam + 0.25, 0.13, 8, 28), plate, middle, 0, 0, [0, Math.PI / 2, 0]);
    ring.scale.set(1, 1, 1.4);
    const lit = new THREE.MeshStandardMaterial({ color: 0xffe3a3, emissive: 0xffd27a, emissiveIntensity: 1.2 });
    for (const dx of [-0.2, 0.2]) add(new THREE.TorusGeometry(beam + 0.25, 0.045, 6, 28), lit, middle + dx, 0, 0, [0, Math.PI / 2, 0]);
    for (const a of [0, Math.PI / 2, Math.PI, (3 * Math.PI) / 2]) {
      add(new THREE.BoxGeometry(0.06, 0.06, beam + 0.2), dark, middle, Math.sin(a) * 0.5 * (beam + 0.25), Math.cos(a) * 0.5 * (beam + 0.25), [a, 0, 0]);
    }
  } else if (role === "scout") {
    // A dish on a mast and long fins: all eyes, no teeth.
    add(new THREE.CylinderGeometry(0.03, 0.03, 0.4, 6), dark, middle + 0.1, deck + 0.2, 0);
    const dish = add(new THREE.SphereGeometry(0.26, 16, 8, 0, Math.PI * 2, 0, Math.PI / 3), trim, middle + 0.1, deck + 0.42, 0, [0, 0, -Math.PI / 2.6]);
    dish.material = new THREE.MeshStandardMaterial({ color: 0xd6e2f5, metalness: 0.7, roughness: 0.25, side: THREE.DoubleSide });
    for (const z of [-1, 1]) add(new THREE.BoxGeometry(0.9, 0.03, 0.5), trim, middle - 0.3, 0, z * (beam + 0.2), [0, z * 0.5, 0]);
    add(cyl(0.02, 0.9, 4), dark, (mounts[0] ?? 0) + 0.9, 0, 0);
  } else if (role === "troop") {
    // Cargo pods slung along both flanks.
    for (const z of [-1, 1]) {
      for (const x of [middle + 0.35, middle - 0.35]) add(new THREE.BoxGeometry(0.6, 0.32, 0.3), dark, x, -0.05, z * (beam + 0.12));
    }
  }

  if (!drive) scale = 0.85;
  g.scale.set(scale, 1, 1);
  for (const [x, y, z, s] of engines) {
    const flame = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: glowTexture(),
        color: drive ? 0x7fb4ff : 0x445066,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        transparent: true,
        opacity: drive ? 1 : 0.35,
      }),
    );
    flame.position.set(x, y, z);
    flame.scale.setScalar(s * 1.6);
    flame.userData.engine = s;
    g.add(flame);
  }
  return g;
}
