import type { Galaxy, PlanetId, SystemId } from "@game/sim";
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { CSS2DObject } from "three/addons/renderers/CSS2DRenderer.js";
import { PLANET_RADIUS, STAR_COLORS, STAR_SCALE, hex } from "./palette";
import { atmosphereMaterial, makeNebula, planetMaterial, starMaterial } from "./shaders";
import { glowTexture, makeStarfield, ringTexture } from "./textures";
import { type PickResult, type View, disposeScene } from "./view";

interface PlanetObjects {
  id: PlanetId;
  pivot: THREE.Group;
  body: THREE.Mesh;
  label: HTMLDivElement;
  radius: number;
  phase: number;
  speed: number;
}

/** Orbit radius in scene units for an orbit number. */
const orbitRadius = (orbit: number) => 2.4 + orbit * 1.55;

/** Small deterministic hash → [0, 1), so planets start at stable positions. */
function unit(n: number): number {
  let h = Math.imul(n + 0x9e3779b9, 0x85ebca6b) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35) >>> 0;
  return ((h ^ (h >>> 16)) >>> 0) / 0x1_0000_0000;
}

/** Inside one star system: the star, orbit rings and orbiting planets. */
export class SystemView implements View {
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(45, 1, 0.1, 500);
  private controls: OrbitControls | undefined;
  private readonly planets: PlanetObjects[] = [];
  private readonly selectionRing: THREE.Sprite;
  /** Shader materials that animate with time. */
  private readonly animated: THREE.ShaderMaterial[] = [];
  private hovered: PlanetId | null = null;
  private selected: PlanetId | null = null;

  /**
   * `owners` colours each settled planet by its empire. An unexplored system
   * shows only its star: the player doesn't know what orbits it yet.
   */
  constructor(
    galaxy: Galaxy,
    systemId: SystemId,
    owners: ReadonlyMap<PlanetId, number>,
    explored: boolean,
    seed: number,
  ) {
    const system = galaxy.systems[systemId]!;
    const planetIds = explored ? system.planetIds : [];
    const starColor = STAR_COLORS[system.starClass];
    const starScale = STAR_SCALE[system.starClass];

    this.scene.background = new THREE.Color(0x03040a);
    this.scene.add(makeNebula(190, seed), makeStarfield(200));

    const surface = starMaterial(starColor);
    this.animated.push(surface);
    const star = new THREE.Mesh(new THREE.SphereGeometry(0.9 * starScale, 48, 32), surface);
    const corona = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: glowTexture(),
        color: starColor,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        transparent: true,
      }),
    );
    corona.scale.setScalar(7 * starScale);
    this.scene.add(star, corona);

    const light = new THREE.PointLight(starColor, 3.2, 0, 0);
    this.scene.add(light, new THREE.AmbientLight(0x8899bb, 0.25));

    const outer = Math.max(4, ...planetIds.map((pid) => galaxy.planets[pid]!.orbit));
    this.camera.position.set(0, orbitRadius(outer) * 0.95, orbitRadius(outer) * 1.55);

    for (const pid of planetIds) {
      const p = galaxy.planets[pid]!;
      const r = orbitRadius(p.orbit);

      const ringPts = Array.from({ length: 129 }, (_, i) => {
        const a = (i / 128) * Math.PI * 2;
        return new THREE.Vector3(Math.cos(a) * r, 0, Math.sin(a) * r);
      });
      this.scene.add(
        new THREE.Line(
          new THREE.BufferGeometry().setFromPoints(ringPts),
          new THREE.LineBasicMaterial({ color: 0x3a5585, transparent: true, opacity: 0.45, depthWrite: false }),
        ),
      );

      const radius = PLANET_RADIUS[p.size] * (p.kind === "gas" ? 1.35 : 1);
      const homeColor = owners.get(pid);
      const material = planetMaterial(p.kind, pid, starColor, homeColor ?? null);
      this.animated.push(material);
      const body = new THREE.Mesh(new THREE.SphereGeometry(radius, 48, 32), material);
      body.position.set(r, 0, 0);
      body.userData.planetId = pid;
      const air = atmosphereMaterial(p.kind);
      if (air) {
        const shell = new THREE.Mesh(new THREE.SphereGeometry(radius * 1.07, 48, 32), air);
        shell.raycast = () => {};
        body.add(shell);
      }

      if (p.kind === "gas" && pid % 2 === 0) {
        const rings = new THREE.Mesh(
          new THREE.RingGeometry(radius * 1.35, radius * 2.0, 48),
          new THREE.MeshBasicMaterial({
            color: 0xd8c3a0,
            side: THREE.DoubleSide,
            transparent: true,
            opacity: 0.45,
            depthWrite: false,
          }),
        );
        rings.rotation.x = -Math.PI / 2 + 0.35;
        body.add(rings);
      }

      if (homeColor !== undefined) {
        const marker = new THREE.Sprite(
          new THREE.SpriteMaterial({ map: ringTexture(), color: homeColor, depthWrite: false, transparent: true }),
        );
        marker.scale.setScalar(radius * 3.4);
        body.add(marker);
      }

      const label = document.createElement("div");
      label.className = "planet-label";
      label.textContent = p.name;
      if (homeColor !== undefined) {
        label.style.color = hex(homeColor);
        label.classList.add("home");
      }
      const labelObj = new CSS2DObject(label);
      labelObj.position.set(0, -radius - 0.18, 0);
      labelObj.center.set(0.5, 0);
      body.add(labelObj);

      const pivot = new THREE.Group();
      pivot.add(body);
      this.scene.add(pivot);
      this.planets.push({
        id: pid,
        pivot,
        body,
        label,
        radius,
        phase: unit(pid) * Math.PI * 2,
        speed: 0.5 / p.orbit ** 1.5,
      });
    }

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
    this.controls.minDistance = 3;
    this.controls.maxDistance = 60;
  }

  deactivate(): void {
    this.controls?.dispose();
    this.controls = undefined;
    for (const p of this.planets) p.label.style.display = "none";
  }

  setHovered(id: PlanetId | null): void {
    if (id === this.hovered) return;
    this.find(this.hovered)?.label.classList.remove("hovered");
    this.hovered = id;
    this.find(id)?.label.classList.add("hovered");
  }

  setSelected(id: PlanetId | null): void {
    this.find(this.selected)?.label.classList.remove("selected");
    this.selected = id;
    this.find(id)?.label.classList.add("selected");
    this.selectionRing.visible = id !== null;
  }

  update(dt: number, time: number): void {
    this.controls?.update(dt);
    for (const m of this.animated) m.uniforms.uTime!.value = time;
    for (const p of this.planets) {
      p.pivot.rotation.y = p.phase + time * p.speed;
      p.body.rotation.y = time * 0.3;
    }
    const sel = this.find(this.selected);
    if (sel) {
      sel.body.getWorldPosition(this.selectionRing.position);
      this.selectionRing.scale.setScalar(sel.radius * 4 * (1 + 0.06 * Math.sin(time * 4)));
    }
  }

  pick(raycaster: THREE.Raycaster): PickResult {
    const hit = raycaster.intersectObjects(
      this.planets.map((p) => p.body),
      false,
    )[0];
    return hit ? { kind: "planet", id: hit.object.userData.planetId as number } : null;
  }

  dispose(): void {
    this.deactivate();
    disposeScene(this.scene);
  }

  private find(id: PlanetId | null): PlanetObjects | undefined {
    return id === null ? undefined : this.planets.find((p) => p.id === id);
  }
}
