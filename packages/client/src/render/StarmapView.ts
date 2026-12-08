import type { Galaxy, SystemId } from "@game/sim";
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { CSS2DObject } from "three/addons/renderers/CSS2DRenderer.js";
import { STAR_COLORS, STAR_SCALE, WORLD_SCALE } from "./palette";
import { glowTexture, makeStarfield, ringTexture } from "./textures";
import { type PickResult, type View, disposeScene, easeInOut } from "./view";

export interface HomeMarker {
  systemId: SystemId;
  color: number;
}

interface StarObjects {
  group: THREE.Group;
  glow: THREE.Sprite;
  label: HTMLDivElement;
  baseGlow: number;
}

const LANE_COLOR = 0x5b7fc0;
const LANE_HIGHLIGHT = 0xa9c8ff;

/** The rotatable 3D cluster: stars, lanes, names and home markers. */
export class StarmapView implements View {
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(45, 1, 0.1, 500);
  private controls: OrbitControls | undefined;
  private readonly stars: StarObjects[] = [];
  private readonly hitMeshes: THREE.Mesh[] = [];
  private readonly highlightLanes: THREE.LineSegments;
  private readonly selectionRing: THREE.Sprite;
  private hovered: SystemId | null = null;
  private selected: SystemId | null = null;
  private autoRotate = true;
  private flight: { from: THREE.Vector3; to: THREE.Vector3; t: number } | null = null;
  private readonly tmp = new THREE.Vector3();

  constructor(
    private readonly galaxy: Galaxy,
    homes: readonly HomeMarker[],
  ) {
    this.scene.background = new THREE.Color(0x03040a);
    this.scene.add(makeStarfield(200));

    const extent = Math.max(...galaxy.systems.map((s) => Math.abs(s.position.x))) * WORLD_SCALE;
    this.camera.position.set(0, extent * 1.0, extent * 2.3);

    const hitGeom = new THREE.SphereGeometry(0.45, 8, 6);
    const hitMat = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false });
    const homeBySystem = new Map(homes.map((h) => [h.systemId, h.color]));

    for (const system of galaxy.systems) {
      const color = STAR_COLORS[system.starClass];
      const scale = STAR_SCALE[system.starClass];
      const group = new THREE.Group();
      group.position.copy(this.toScene(system.id));

      const core = new THREE.Mesh(
        new THREE.SphereGeometry(0.11 * scale, 16, 12),
        new THREE.MeshBasicMaterial({ color }),
      );
      const glow = new THREE.Sprite(
        new THREE.SpriteMaterial({
          map: glowTexture(),
          color,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
          transparent: true,
        }),
      );
      const baseGlow = 1.1 * scale;
      glow.scale.setScalar(baseGlow);

      const hit = new THREE.Mesh(hitGeom, hitMat);
      hit.userData.systemId = system.id;
      this.hitMeshes.push(hit);

      const label = document.createElement("div");
      label.className = "star-label";
      label.textContent = system.name;
      const labelObj = new CSS2DObject(label);
      labelObj.position.set(0, -0.32, 0);
      labelObj.center.set(0.5, 0);

      group.add(core, glow, hit, labelObj);

      const homeColor = homeBySystem.get(system.id);
      if (homeColor !== undefined) {
        const ring = new THREE.Sprite(
          new THREE.SpriteMaterial({ map: ringTexture(), color: homeColor, depthWrite: false, transparent: true }),
        );
        ring.scale.setScalar(0.62);
        group.add(ring);
        label.style.color = `#${homeColor.toString(16).padStart(6, "0")}`;
        label.classList.add("home");
      }

      this.scene.add(group);
      this.stars.push({ group, glow, label, baseGlow });
    }

    this.scene.add(
      new THREE.LineSegments(
        this.laneGeometry(galaxy.lanes),
        new THREE.LineBasicMaterial({ color: LANE_COLOR, transparent: true, opacity: 0.6, depthWrite: false }),
      ),
    );

    this.highlightLanes = new THREE.LineSegments(
      new THREE.BufferGeometry(),
      new THREE.LineBasicMaterial({ color: LANE_HIGHLIGHT, transparent: true, opacity: 0.95, depthWrite: false }),
    );
    this.scene.add(this.highlightLanes);

    this.selectionRing = new THREE.Sprite(
      new THREE.SpriteMaterial({ map: ringTexture(), color: 0xffffff, depthWrite: false, transparent: true }),
    );
    this.selectionRing.visible = false;
    this.scene.add(this.selectionRing);
  }

  activate(dom: HTMLElement): void {
    this.controls = new OrbitControls(this.camera, dom);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;
    this.controls.minDistance = 2;
    this.controls.maxDistance = 45;
    this.controls.autoRotate = this.autoRotate;
    this.controls.autoRotateSpeed = 0.35;
    if (this.selected !== null) this.controls.target.copy(this.toScene(this.selected));
    // Any manual interaction cancels a camera flight.
    this.controls.addEventListener("start", () => {
      this.flight = null;
    });
  }

  deactivate(): void {
    this.controls?.dispose();
    this.controls = undefined;
    for (const s of this.stars) s.label.style.display = "none";
  }

  setAutoRotate(on: boolean): void {
    this.autoRotate = on;
    if (this.controls) this.controls.autoRotate = on;
  }

  setHovered(id: SystemId | null): void {
    if (id === this.hovered) return;
    if (this.hovered !== null) this.stars[this.hovered]?.label.classList.remove("hovered");
    this.hovered = id;
    if (id !== null) this.stars[id]?.label.classList.add("hovered");
  }

  setSelected(id: SystemId | null, focus = true): void {
    if (this.selected !== null) this.stars[this.selected]?.label.classList.remove("selected");
    this.selected = id;

    const old = this.highlightLanes.geometry;
    this.highlightLanes.geometry =
      id === null
        ? new THREE.BufferGeometry()
        : this.laneGeometry(this.galaxy.lanes.filter((l) => l.a === id || l.b === id));
    old.dispose();

    this.selectionRing.visible = id !== null;
    if (id === null) return;
    this.stars[id]?.label.classList.add("selected");
    this.selectionRing.position.copy(this.toScene(id));
    if (focus && this.controls) {
      this.flight = { from: this.controls.target.clone(), to: this.toScene(id), t: 0 };
    }
  }

  update(dt: number, time: number): void {
    if (this.flight && this.controls) {
      this.flight.t = Math.min(1, this.flight.t + dt / 0.7);
      this.controls.target.lerpVectors(this.flight.from, this.flight.to, easeInOut(this.flight.t));
      if (this.flight.t >= 1) this.flight = null;
    }
    this.controls?.update(dt);

    const pulse = 1 + 0.08 * Math.sin(time * 4);
    this.selectionRing.scale.setScalar(0.9 * pulse);

    // Fade labels with distance so the far side of the cluster stays readable.
    const camDist = this.camera.position.distanceTo(this.controls?.target ?? this.tmp.set(0, 0, 0));
    for (let i = 0; i < this.stars.length; i++) {
      const s = this.stars[i]!;
      const d = this.camera.position.distanceTo(s.group.position);
      // Stars in front of the focus point stay crisp; those behind fade out.
      const near = Math.min(1, Math.max(0.08, 1.75 - (1.15 * d) / camDist));
      const emphasised = i === this.hovered || i === this.selected;
      s.label.style.opacity = emphasised ? "1" : near.toFixed(2);
      s.glow.scale.setScalar(s.baseGlow * (i === this.hovered ? 1.6 : 1));
    }
  }

  pick(raycaster: THREE.Raycaster): PickResult {
    const hit = raycaster.intersectObjects(this.hitMeshes, false)[0];
    return hit ? { kind: "system", id: hit.object.userData.systemId as number } : null;
  }

  dispose(): void {
    this.deactivate();
    disposeScene(this.scene);
  }

  private toScene(id: SystemId): THREE.Vector3 {
    const p = this.galaxy.systems[id]!.position;
    return new THREE.Vector3(p.x * WORLD_SCALE, p.y * WORLD_SCALE, p.z * WORLD_SCALE);
  }

  private laneGeometry(lanes: readonly { a: number; b: number }[]): THREE.BufferGeometry {
    const pts: number[] = [];
    for (const l of lanes) pts.push(...this.toScene(l.a).toArray(), ...this.toScene(l.b).toArray());
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pts, 3));
    return g;
  }
}
