import type { Galaxy, SystemId } from "@game/sim";
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { CSS2DObject } from "three/addons/renderers/CSS2DRenderer.js";
import { STAR_COLORS, STAR_SCALE, WORLD_SCALE } from "./palette";
import { makeNebula } from "./shaders";
import { fleetTexture, glowTexture, makeStarfield, ringTexture } from "./textures";
import { type PickResult, type View, disposeScene, easeInOut } from "./view";

/** A fleet on the map: at `systemId`, or a fraction `t` of the way along the lane to `next`. */
export interface FleetMarker {
  id: number;
  color: number;
  systemId: SystemId;
  next: SystemId | null;
  t: number;
  selected: boolean;
}

/** A route to draw: from a fleet's position through a list of systems. */
export interface RouteLine {
  from: { systemId: SystemId; next: SystemId | null; t: number };
  systems: SystemId[];
}

interface StarObjects {
  group: THREE.Group;
  glow: THREE.Sprite;
  label: HTMLDivElement;
  baseGlow: number;
  ring: THREE.Sprite | null;
}

const LANE_COLOR = 0x5b7fc0;
const LANE_HIGHLIGHT = 0xa9c8ff;
const ROUTE_COLOR = 0xffd166;
const PREVIEW_COLOR = 0xffffff;

/** The rotatable 3D cluster: stars, lanes, names, owner rings, fleets and routes. */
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
  /** Star names sit on stars, which never move. */
  readonly labelsFollowCamera = true;
  private readonly tmp = new THREE.Vector3();
  private readonly fleetGroup = new THREE.Group();
  private fleetSprites: THREE.Sprite[] = [];
  private readonly routeLines = new THREE.Group();
  private alerts: THREE.Sprite[] = [];

  constructor(
    private readonly galaxy: Galaxy,
    seed: number,
  ) {
    this.scene.background = new THREE.Color(0x03040a);
    this.scene.add(makeNebula(190, seed), makeStarfield(200));

    const extent = Math.max(...galaxy.systems.map((s) => Math.abs(s.position.x))) * WORLD_SCALE;
    this.camera.position.set(0, extent * 1.0, extent * 2.3);

    const hitGeom = new THREE.SphereGeometry(0.45, 8, 6);
    const hitMat = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false });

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
      this.scene.add(group);
      this.stars.push({ group, glow, label, baseGlow, ring: null });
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
    this.scene.add(this.selectionRing, this.fleetGroup, this.routeLines);
  }

  /** Ring and tint the systems where empires have colonies. */
  setOwners(owners: ReadonlyMap<SystemId, number>): void {
    for (const [id, star] of this.stars.entries()) {
      const color = owners.get(id);
      if (color === undefined) {
        if (star.ring) {
          star.ring.removeFromParent();
          star.ring.material.dispose();
          star.ring = null;
        }
        star.label.style.color = "";
        star.label.classList.remove("home");
        continue;
      }
      if (!star.ring) {
        star.ring = new THREE.Sprite(new THREE.SpriteMaterial({ map: ringTexture(), depthWrite: false, transparent: true }));
        star.ring.scale.setScalar(0.62);
        star.group.add(star.ring);
      }
      star.ring.material.color.set(color);
      star.label.style.color = `#${color.toString(16).padStart(6, "0")}`;
      star.label.classList.add("home");
    }
  }

  /** Dim the names of systems the player hasn't explored. */
  setExplored(explored: ReadonlySet<SystemId>): void {
    for (const [id, star] of this.stars.entries()) star.label.classList.toggle("unexplored", !explored.has(id));
  }

  setFleets(markers: readonly FleetMarker[]): void {
    for (const s of this.fleetSprites) {
      s.material.dispose();
      s.removeFromParent();
    }
    this.fleetSprites = [];
    // Fleets at the same spot stack upwards.
    const stacks = new Map<string, number>();
    for (const m of markers) {
      const key = m.t > 0 && m.next !== null ? `${m.systemId}>${m.next}>${m.t.toFixed(2)}` : `${m.systemId}`;
      const n = stacks.get(key) ?? 0;
      stacks.set(key, n + 1);
      const sprite = new THREE.Sprite(
        new THREE.SpriteMaterial({ map: fleetTexture(), color: m.color, depthWrite: false, depthTest: false, transparent: true }),
      );
      sprite.position.copy(this.pointOn(m)).add(this.tmp.set(0.24 + n * 0.17, 0.22, 0));
      sprite.scale.setScalar(m.selected ? 0.26 : 0.19);
      sprite.renderOrder = 5;
      sprite.userData.fleetId = m.id;
      sprite.userData.selected = m.selected;
      this.fleetGroup.add(sprite);
      this.fleetSprites.push(sprite);
    }
  }

  /** Mark systems where battles were fought with a pulsing red ring. */
  setAlerts(systems: ReadonlySet<SystemId>): void {
    for (const a of this.alerts) {
      a.material.dispose();
      a.removeFromParent();
    }
    this.alerts = [...systems].map((id) => {
      const ring = new THREE.Sprite(
        new THREE.SpriteMaterial({ map: ringTexture(), color: 0xff4d4d, depthWrite: false, transparent: true }),
      );
      ring.position.copy(this.toScene(id));
      this.scene.add(ring);
      return ring;
    });
  }

  /** Draw the selected fleet's route (solid) and a proposed one (dashed). */
  setRoutes(active: RouteLine | null, preview: RouteLine | null): void {
    for (const child of [...this.routeLines.children]) {
      const line = child as THREE.Line;
      line.geometry.dispose();
      (line.material as THREE.Material).dispose();
      line.removeFromParent();
    }
    const draw = (route: RouteLine, material: THREE.LineBasicMaterial | THREE.LineDashedMaterial) => {
      if (route.systems.length === 0) return;
      const pts = [this.pointOn(route.from), ...route.systems.map((s) => this.toScene(s))];
      const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), material);
      line.computeLineDistances();
      line.renderOrder = 4;
      this.routeLines.add(line);
    };
    if (active) draw(active, new THREE.LineBasicMaterial({ color: ROUTE_COLOR, transparent: true, opacity: 0.95, depthTest: false }));
    if (preview) {
      draw(
        preview,
        new THREE.LineDashedMaterial({ color: PREVIEW_COLOR, dashSize: 0.18, gapSize: 0.12, transparent: true, opacity: 0.9, depthTest: false }),
      );
    }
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
    for (const a of this.alerts) {
      a.scale.setScalar(0.8 + 0.25 * ((time * 1.2) % 1));
      a.material.opacity = 1 - ((time * 1.2) % 1);
    }
    for (const s of this.fleetSprites) if (s.userData.selected) s.scale.setScalar(0.26 * (1 + 0.12 * Math.sin(time * 5)));

    // Fade labels with distance so the far side of the cluster stays readable.
    const camDist = this.camera.position.distanceTo(this.controls?.target ?? this.tmp.set(0, 0, 0));
    for (let i = 0; i < this.stars.length; i++) {
      const s = this.stars[i]!;
      const d = this.camera.position.distanceTo(s.group.position);
      // Stars in front of the focus point stay crisp; those behind fade out.
      const near = Math.min(1, Math.max(0.08, 1.75 - (1.15 * d) / camDist));
      const emphasised = i === this.hovered || i === this.selected;
      // Only touch the style when it changes: a write per label per frame makes the browser restyle them all.
      const opacity = emphasised ? "1" : near.toFixed(2);
      if (s.label.style.opacity !== opacity) s.label.style.opacity = opacity;
      s.glow.scale.setScalar(s.baseGlow * (i === this.hovered ? 1.6 : 1));
    }
  }

  busy(): boolean {
    return this.flight !== null;
  }

  pick(raycaster: THREE.Raycaster): PickResult {
    const fleet = raycaster.intersectObjects(this.fleetSprites, false)[0];
    if (fleet) return { kind: "fleet", id: fleet.object.userData.fleetId as number };
    const hit = raycaster.intersectObjects(this.hitMeshes, false)[0];
    return hit ? { kind: "system", id: hit.object.userData.systemId as number } : null;
  }

  dispose(): void {
    this.deactivate();
    disposeScene(this.scene);
  }

  private pointOn(at: { systemId: SystemId; next: SystemId | null; t: number }): THREE.Vector3 {
    const from = this.toScene(at.systemId);
    return at.next === null || at.t <= 0 ? from : from.lerp(this.toScene(at.next), at.t);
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
