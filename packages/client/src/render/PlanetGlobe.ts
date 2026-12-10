import type { PlanetKind } from "@game/sim";
import * as THREE from "three";
import { FramePacer, MAX_PIXEL_RATIO } from "./GameRenderer";
import { CSS2DObject, CSS2DRenderer } from "three/addons/renderers/CSS2DRenderer.js";
import { reducedMotion } from "../game/settings";
import { atmosphereMaterial, planetMaterial } from "./shaders";
import { SQ3, capAngle, projector } from "./globeLayout";
import { makeStarfield } from "./textures";

/**
 * A colony's planet up close: the same procedural world as in the system view,
 * with its hex tiles laid over the face of the globe and buildings standing on
 * them. Drag to turn it, scroll to zoom, click a tile.
 */

export interface GlobePlanet {
  kind: PlanetKind;
  /** Varies the terrain; the planet id, as in the system view. */
  seed: number;
  star: number;
  /** City lights' colour for a settled world. */
  lights: number | null;
  /** Hex radius of the surface. */
  radius: number;
}

/** How one tile should look right now. */
export interface GlobeTile {
  q: number;
  r: number;
  /** CSS colour of its terrain. */
  terrain: string;
  /** Whether anything can ever be built on it. */
  buildable: boolean;
  /** Plain ground shows the world beneath; special terrain is tinted. */
  special: boolean;
  building: { id: string; color: string; code: string; staffed: boolean; value: { value: number; color: string } | null } | null;
  queued: { id: string; color: string; code: string; n: number } | null;
}

export interface GlobeHighlight {
  hovered: number | null;
  selected: number | null;
  /** The building being placed, if any, and whether it fits the hovered tile. */
  brush: { color: string; ok: boolean } | null;
  /** Text shown over the hovered tile. */
  label: string | null;
}

interface Callbacks {
  onHover(index: number | null): void;
  onClick(index: number): void;
}

const UP = new THREE.Vector3(0, 1, 0);
/** Where the light comes from, seen from the camera: front, left and a little above. */
const LIGHT = new THREE.Vector3(-0.55, 0.32, 0.78).normalize();
/** The globe sits away from the origin, where the planet shader puts its star. */
const CENTRE = LIGHT.clone().multiplyScalar(-12);
const FILL_R = 1.004;
const DISTANCE = 4.3;
/** Start looking at the tiles from a little above. */
const TILT = 0.42;
const LINE_R = 1.006;

const TILE_VERTEX = /* glsl */ `
varying vec3 vPosW;
void main() {
  vec4 world = modelMatrix * vec4(position, 1.0);
  vPosW = world.xyz;
  gl_Position = projectionMatrix * viewMatrix * world;
}
`;

const TILE_FRAGMENT = /* glsl */ `
uniform vec3 uColor;
uniform float uOpacity;
uniform vec3 uCentre;
varying vec3 vPosW;
void main() {
  vec3 N = normalize(vPosW - uCentre);
  float day = smoothstep(-0.25, 0.35, dot(N, normalize(-vPosW)));
  gl_FragColor = vec4(uColor * (0.45 + 0.55 * day), uOpacity);
  #include <colorspace_fragment>
}
`;

const hexCentre = (q: number, r: number) => ({ x: SQ3 * (q + r / 2), y: 1.5 * r });
const corner = (i: number) => {
  const a = ((60 * i - 30) * Math.PI) / 180;
  return { x: Math.cos(a), y: Math.sin(a) };
};

/** A curved hex patch hugging the sphere. */
function tileGeometry(q: number, r: number, project: ReturnType<typeof projector>, inset: number): THREE.BufferGeometry {
  const c = hexCentre(q, r);
  const n = 5;
  const pos: number[] = [];
  const v = new THREE.Vector3();
  const push = (x: number, y: number) => {
    project(x, y, v).multiplyScalar(FILL_R);
    pos.push(v.x, v.y, v.z);
  };
  for (let side = 0; side < 6; side++) {
    const a = corner(side);
    const b = corner((side + 1) % 6);
    const at = (i: number, j: number) => [c.x + ((a.x * i + b.x * j) * inset) / n, c.y + ((a.y * i + b.y * j) * inset) / n] as const;
    for (let i = 0; i < n; i++) {
      for (let j = 0; j < n - i; j++) {
        push(...at(i, j));
        push(...at(i + 1, j));
        push(...at(i, j + 1));
        if (j < n - i - 1) {
          push(...at(i + 1, j));
          push(...at(i + 1, j + 1));
          push(...at(i, j + 1));
        }
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  return g;
}

/** A hex's outline, following the curve of the sphere. */
function outlineGeometry(q: number, r: number, project: ReturnType<typeof projector>, inset: number): THREE.BufferGeometry {
  const c = hexCentre(q, r);
  const pts: THREE.Vector3[] = [];
  const steps = 6;
  for (let side = 0; side < 6; side++) {
    const a = corner(side);
    const b = corner((side + 1) % 6);
    for (let s = 0; s < steps; s++) {
      const t = s / steps;
      const x = c.x + (a.x + (b.x - a.x) * t) * inset;
      const y = c.y + (a.y + (b.y - a.y) * t) * inset;
      pts.push(project(x, y).multiplyScalar(LINE_R));
    }
  }
  pts.push(pts[0]!.clone());
  return new THREE.BufferGeometry().setFromPoints(pts);
}

/** A small number from a building's id, so each kind of building has its own height. */
function idHash(id: string): number {
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 16777619);
  return ((h >>> 0) % 1000) / 1000;
}

interface TileParts {
  fill: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  line: THREE.Line<THREE.BufferGeometry, THREE.LineBasicMaterial>;
  /** Outward unit normal at the tile's centre, in globe space. */
  normal: THREE.Vector3;
  structure: THREE.Group | null;
  tag: CSS2DObject | null;
  spec: GlobeTile | null;
}

export class PlanetGlobe {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly labels = new CSS2DRenderer();
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(32, 1, 0.05, 400);
  private readonly globe = new THREE.Group();
  private readonly planet: THREE.Mesh;
  private readonly material: THREE.ShaderMaterial;
  private readonly tiles: TileParts[] = [];
  private readonly hoverTag: CSS2DObject;
  private readonly raycaster = new THREE.Raycaster();
  private readonly pointer = new THREE.Vector2();
  private readonly clock = new THREE.Clock();
  private readonly resizeObserver: ResizeObserver;
  /** Tile size on the sphere, for scaling buildings. */
  private readonly tileSize: number;
  private distance = DISTANCE;
  private time = 0;
  private frame = 0;
  private readonly pacer = new FramePacer();
  /** What the labels were last placed for: the globe's turn, the zoom, and a count of changes to the tiles. */
  private labelsPlacedFor = "";
  private changes = 0;
  private drag: { x: number; y: number; moved: boolean } | null = null;
  private hovered: number | null = null;
  private highlight: GlobeHighlight = { hovered: null, selected: null, brush: null, label: null };

  constructor(
    private readonly container: HTMLElement,
    planet: GlobePlanet,
    private readonly callbacks: Callbacks,
  ) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, MAX_PIXEL_RATIO));
    this.renderer.setClearColor(0x03040a);
    container.appendChild(this.renderer.domElement);
    this.labels.domElement.className = "globe-labels";
    container.appendChild(this.labels.domElement);

    this.scene.add(makeStarfield(150, 1800));
    this.globe.position.copy(CENTRE);
    this.globe.rotation.x = TILT;
    this.scene.add(this.globe);

    this.material = planetMaterial(planet.kind, planet.seed, planet.star, planet.lights, 0.035);
    this.planet = new THREE.Mesh(new THREE.SphereGeometry(1, 192, 128), this.material);
    this.globe.add(this.planet);
    const air = atmosphereMaterial(planet.kind);
    if (air) {
      const shell = new THREE.Mesh(new THREE.SphereGeometry(1.045, 96, 64), air);
      shell.raycast = () => {};
      this.globe.add(shell);
    }

    // Buildings are ordinary lit meshes: light them from the same star.
    const sun = new THREE.DirectionalLight(0xffffff, 2.2);
    sun.position.set(0, 0, 0);
    sun.target = this.globe;
    this.scene.add(sun, sun.target, new THREE.AmbientLight(0x8090b0, 0.35));

    const project = projector(planet.radius);
    this.tileSize = capAngle(planet.radius) / (SQ3 * planet.radius + 1);
    for (let r = -planet.radius; r <= planet.radius; r++) {
      for (let q = -planet.radius; q <= planet.radius; q++) {
        if (Math.abs(q + r) > planet.radius) continue;
        const index = this.tiles.length;
        const fill = new THREE.Mesh(
          tileGeometry(q, r, project, 0.93),
          new THREE.ShaderMaterial({
            vertexShader: TILE_VERTEX,
            fragmentShader: TILE_FRAGMENT,
            uniforms: {
              uColor: { value: new THREE.Color() },
              uOpacity: { value: 0 },
              uCentre: { value: CENTRE },
            },
            transparent: true,
            depthWrite: false,
            side: THREE.DoubleSide,
          }),
        );
        fill.userData.tile = index;
        const line = new THREE.Line(
          outlineGeometry(q, r, project, 0.93),
          new THREE.LineBasicMaterial({ transparent: true, depthWrite: false }),
        );
        line.raycast = () => {};
        const c = hexCentre(q, r);
        this.globe.add(fill, line);
        this.tiles.push({ fill, line, normal: project(c.x, c.y), structure: null, tag: null, spec: null });
      }
    }

    const hoverEl = document.createElement("div");
    hoverEl.className = "globe-hover";
    this.hoverTag = new CSS2DObject(hoverEl);
    this.hoverTag.center.set(0.5, 1.6);
    this.hoverTag.visible = false;
    this.globe.add(this.hoverTag);

    const canvas = this.renderer.domElement;
    canvas.addEventListener("pointerdown", this.onPointerDown);
    canvas.addEventListener("pointermove", this.onPointerMove);
    canvas.addEventListener("pointerup", this.onPointerUp);
    canvas.addEventListener("pointerleave", this.onPointerLeave);
    canvas.addEventListener("wheel", this.onWheel, { passive: false });

    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(container);
    this.resize();
    this.loop();
  }

  /** Terrain, buildings and queued work, tile by tile in surface order. */
  setTiles(specs: readonly GlobeTile[]): void {
    this.changes++;
    specs.forEach((spec, i) => {
      const t = this.tiles[i];
      if (!t) return;
      const before = t.spec;
      t.spec = spec;
      const same =
        before !== null &&
        before.building?.id === spec.building?.id &&
        before.building?.staffed === spec.building?.staffed &&
        before.building?.value?.value === spec.building?.value?.value &&
        before.queued?.id === spec.queued?.id &&
        before.queued?.n === spec.queued?.n;
      if (!same) this.rebuildStructure(t, spec);
    });
    this.paint();
  }

  setHighlight(h: GlobeHighlight): void {
    this.changes++;
    this.highlight = h;
    this.paint();
  }

  /** Turn the tiles back to face the camera. */
  recentre(): void {
    this.globe.quaternion.setFromEuler(new THREE.Euler(TILT, 0, 0));
    this.distance = DISTANCE;
  }

  dispose(): void {
    cancelAnimationFrame(this.frame);
    this.resizeObserver.disconnect();
    const canvas = this.renderer.domElement;
    canvas.removeEventListener("pointerdown", this.onPointerDown);
    canvas.removeEventListener("pointermove", this.onPointerMove);
    canvas.removeEventListener("pointerup", this.onPointerUp);
    canvas.removeEventListener("pointerleave", this.onPointerLeave);
    canvas.removeEventListener("wheel", this.onWheel);
    this.scene.traverse((o) => {
      const m = o as THREE.Mesh;
      m.geometry?.dispose();
      const mat = m.material as THREE.Material | THREE.Material[] | undefined;
      if (Array.isArray(mat)) mat.forEach((x) => x.dispose());
      else mat?.dispose();
    });
    this.renderer.dispose();
    // Each globe has its own WebGL context; hand it back now rather than when it's collected.
    this.renderer.forceContextLoss();
    canvas.remove();
    this.labels.domElement.remove();
  }

  /** Colours and opacities from the tiles and the highlight. */
  private paint(): void {
    const h = this.highlight;
    this.tiles.forEach((t, i) => {
      const spec = t.spec;
      if (!spec) return;
      const hover = h.hovered === i;
      const selected = h.selected === i;
      const fill = t.fill.material.uniforms;
      (fill.uColor!.value as THREE.Color).set(spec.terrain);
      let opacity = !spec.buildable ? 0.62 : spec.special ? 0.46 : 0.12;
      if (hover) opacity += 0.18;
      if (selected) opacity += 0.12;
      fill.uOpacity!.value = Math.min(opacity, 0.8);

      const line = t.line.material;
      if (hover && h.brush) line.color.set(h.brush.ok ? "#9cf2b0" : "#ff6b6b");
      else if (selected) line.color.set("#ffffff");
      else if (hover) line.color.set("#a9c8ff");
      else line.color.set(spec.special || !spec.buildable ? spec.terrain : "#c8d6f0").lerp(new THREE.Color("#ffffff"), 0.25);
      line.opacity = hover || selected ? 1 : 0.42;
    });

    const target = h.hovered !== null ? this.tiles[h.hovered] : undefined;
    if (target && h.label) {
      this.hoverTag.element.textContent = h.label;
      this.hoverTag.position.copy(target.normal).multiplyScalar(1.02);
      this.hoverTag.visible = true;
    } else {
      this.hoverTag.visible = false;
    }
  }

  private rebuildStructure(t: TileParts, spec: GlobeTile): void {
    if (t.structure) {
      this.globe.remove(t.structure);
      t.structure.traverse((o) => {
        const m = o as THREE.Mesh;
        m.geometry?.dispose();
        (m.material as THREE.Material | undefined)?.dispose();
      });
      t.structure = null;
    }
    if (t.tag) {
      t.tag.element.remove();
      this.globe.remove(t.tag);
      t.tag = null;
    }
    const b = spec.building;
    const q = spec.queued;
    if (!b && !q) return;

    const s = this.tileSize;
    const group = new THREE.Group();
    group.quaternion.setFromUnitVectors(UP, t.normal);
    group.position.copy(t.normal).multiplyScalar(FILL_R);
    const color = new THREE.Color(b ? b.color : q!.color);
    const tall = 0.45 + 0.45 * idHash(b ? b.id : q!.id);

    if (b) {
      const lit = b.staffed;
      const body = (top: number, bottom: number, height: number, x: number, z: number, glow: number) => {
        const m = new THREE.Mesh(
          new THREE.CylinderGeometry(s * top, s * bottom, s * height, 6),
          new THREE.MeshStandardMaterial({
            color: lit ? color : color.clone().multiplyScalar(0.45),
            emissive: lit ? color : new THREE.Color(0),
            emissiveIntensity: glow,
            roughness: 0.45,
            metalness: 0.35,
          }),
        );
        m.position.set(s * x, s * (0.06 + height / 2), s * z);
        return m;
      };
      const pad = new THREE.Mesh(
        new THREE.CylinderGeometry(s * 0.44, s * 0.48, s * 0.06, 6),
        new THREE.MeshStandardMaterial({ color: 0x2a3140, roughness: 0.9 }),
      );
      pad.position.y = s * 0.03;
      const main = body(0.13, 0.18, tall, 0, 0, 0.3);
      const side = body(0.1, 0.13, tall * 0.55, 0.22, 0.1, 0.2);
      const low = body(0.12, 0.15, tall * 0.3, -0.16, 0.18, 0.15);
      const beacon = new THREE.Mesh(
        new THREE.SphereGeometry(s * 0.06, 10, 8),
        new THREE.MeshBasicMaterial({ color: lit ? 0xffffff : 0x555a66 }),
      );
      beacon.position.y = s * (0.08 + tall);
      group.add(pad, main, side, low, beacon);
    } else {
      const ghost = new THREE.Mesh(
        new THREE.CylinderGeometry(s * 0.3, s * 0.36, s * tall, 6),
        new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.35, depthWrite: false }),
      );
      ghost.position.y = s * tall * 0.5;
      const frame = new THREE.LineSegments(
        new THREE.EdgesGeometry(ghost.geometry),
        new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0.85 }),
      );
      frame.position.copy(ghost.position);
      group.add(ghost, frame);
    }
    group.traverse((o) => (o.raycast = () => {}));
    this.globe.add(group);
    t.structure = group;

    const el = document.createElement("div");
    el.className = `globe-tag${b && !b.staffed ? " idle" : ""}${q ? " queued" : ""}`;
    const code = document.createElement("span");
    code.className = "globe-code";
    code.style.background = b ? b.color : "transparent";
    code.style.borderColor = b ? b.color : q!.color;
    code.style.color = b ? "#0b0f18" : q!.color;
    code.textContent = b ? b.code : q!.code;
    el.appendChild(code);
    const extra = document.createElement("span");
    if (b && !b.staffed) {
      extra.textContent = "idle";
      extra.className = "globe-idle";
    } else if (b?.value) {
      extra.textContent = String(b.value.value);
      extra.style.color = b.value.color;
    } else if (q) {
      extra.textContent = `#${q.n}`;
    }
    if (extra.textContent) el.appendChild(extra);
    const tag = new CSS2DObject(el);
    // Under the building, so the label never hides it.
    tag.center.set(0.5, -0.9);
    tag.position.copy(t.normal).multiplyScalar(FILL_R);
    this.globe.add(tag);
    t.tag = tag;
  }

  private loop = (): void => {
    this.frame = requestAnimationFrame(this.loop);
    if (!this.pacer.due()) return;
    const dt = Math.min(this.clock.getDelta(), 0.1);
    if (!reducedMotion()) this.time += dt;
    this.material.uniforms.uTime!.value = this.time;

    this.camera.position.copy(CENTRE).add(new THREE.Vector3(0, 0, this.distance));
    this.camera.lookAt(CENTRE);
    this.camera.updateMatrixWorld();

    // Labels on the far side of the world, or right on its edge, are hidden.
    const toCamera = new THREE.Vector3();
    const n = new THREE.Vector3();
    for (const t of this.tiles) {
      if (!t.tag) continue;
      n.copy(t.normal).applyQuaternion(this.globe.quaternion);
      toCamera.copy(this.camera.position).sub(CENTRE).normalize();
      t.tag.visible = n.dot(toCamera) > 0.25;
    }
    if (this.hoverTag.visible && this.highlight.hovered !== null) {
      const t = this.tiles[this.highlight.hovered]!;
      n.copy(t.normal).applyQuaternion(this.globe.quaternion);
      this.hoverTag.element.style.opacity = n.dot(toCamera.copy(this.camera.position).sub(CENTRE).normalize()) > 0.1 ? "1" : "0";
    }

    this.renderer.render(this.scene, this.camera);
    // Re-placing labels restyles every one of them: only do it when something they hang on moved.
    const q = this.globe.quaternion;
    const key = `${q.x},${q.y},${q.z},${q.w},${this.distance},${this.changes}`;
    if (key !== this.labelsPlacedFor) {
      this.labels.render(this.scene, this.camera);
      this.labelsPlacedFor = key;
    }
  };

  private resize(): void {
    this.changes++;
    const { clientWidth: w, clientHeight: h } = this.container;
    if (w === 0 || h === 0) return;
    this.renderer.setSize(w, h);
    this.labels.setSize(w, h);
    this.camera.aspect = w / h;
    // Keep the whole globe in view in a tall, narrow panel too.
    this.camera.fov = w < h ? 32 * Math.min(1.6, h / w) : 32;
    this.camera.updateProjectionMatrix();
  }

  private pick(event: PointerEvent): number | null {
    const rect = this.renderer.domElement.getBoundingClientRect();
    this.pointer.set(((event.clientX - rect.left) / rect.width) * 2 - 1, -((event.clientY - rect.top) / rect.height) * 2 + 1);
    this.raycaster.setFromCamera(this.pointer, this.camera);
    const hits = this.raycaster.intersectObjects([this.planet, ...this.tiles.map((t) => t.fill)], false);
    // Tiles float just above the ground, so the nearest hit is a tile only on the near side.
    const tile = hits[0]?.object.userData.tile as number | undefined;
    return tile ?? null;
  }

  private setHovered(i: number | null): void {
    if (i === this.hovered) return;
    this.hovered = i;
    this.renderer.domElement.style.cursor = i === null ? "grab" : "pointer";
    this.callbacks.onHover(i);
  }

  private onPointerDown = (e: PointerEvent): void => {
    this.pacer.poke();
    this.drag = { x: e.clientX, y: e.clientY, moved: false };
    this.renderer.domElement.setPointerCapture(e.pointerId);
  };

  private onPointerMove = (e: PointerEvent): void => {
    this.pacer.poke();
    const d = this.drag;
    if (d) {
      const dx = e.clientX - d.x;
      const dy = e.clientY - d.y;
      if (!d.moved && Math.hypot(dx, dy) < 4) return;
      d.moved = true;
      d.x = e.clientX;
      d.y = e.clientY;
      const speed = 0.005 * (this.distance / DISTANCE);
      const turn = new THREE.Quaternion()
        .setFromAxisAngle(new THREE.Vector3(0, 1, 0), dx * speed)
        .multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), dy * speed));
      this.globe.quaternion.premultiply(turn);
      this.renderer.domElement.style.cursor = "grabbing";
      return;
    }
    this.setHovered(this.pick(e));
  };

  private onPointerUp = (e: PointerEvent): void => {
    const d = this.drag;
    this.drag = null;
    if (this.renderer.domElement.hasPointerCapture(e.pointerId)) this.renderer.domElement.releasePointerCapture(e.pointerId);
    if (d && !d.moved) {
      const tile = this.pick(e);
      if (tile !== null) this.callbacks.onClick(tile);
    }
    this.setHovered(this.pick(e));
  };

  private onPointerLeave = (): void => {
    if (!this.drag) this.setHovered(null);
  };

  private onWheel = (e: WheelEvent): void => {
    this.pacer.poke();
    e.preventDefault();
    this.distance = Math.min(5.5, Math.max(1.9, this.distance * Math.exp(e.deltaY * 0.0012)));
  };
}
