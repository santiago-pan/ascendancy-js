import type { FleetId, Galaxy, PlanetId, SystemId } from "@game/sim";
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { CSS2DObject } from "three/addons/renderers/CSS2DRenderer.js";
import { PLANET_RADIUS, STAR_COLORS, STAR_SCALE, hex } from "./palette";
import { atmosphereMaterial, makeNebula, planetMaterial, starMaterial } from "./shaders";
import { HULL_LENGTH, type ShipLook, shipModel } from "./shipModels";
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

/** A fleet in the system: in orbit of a planet, or waiting at the edge where the lanes arrive. */
export interface OrbitFleet {
  id: FleetId;
  name: string;
  color: number;
  orbit: PlanetId | null;
  /** The planet it is flying to, if any. */
  bound: PlanetId | null;
  selected: boolean;
  /** Each ship's look, in fleet order. */
  ships: ShipLook[];
  /** Hit points left across the fleet, 0 to 1. */
  health: number;
  /** At war with the player. */
  hostile: boolean;
  /** The player's own. */
  mine: boolean;
}

interface FleetObjects {
  fleet: OrbitFleet;
  root: THREE.Group;
  /** The formation, turned to the fleet's heading. */
  ships: THREE.Group;
  ring: THREE.Mesh;
  flash: THREE.Sprite;
  label: HTMLDivElement;
  /** The dashed course to the planet it's bound for. */
  course: THREE.Line | null;
  slot: number;
  slots: number;
  heading: number;
  /** Positioned at least once, so its position means something. */
  placed: boolean;
  flight: { from: THREE.Vector3; start: number } | null;
  /** When it arrived; -Infinity when it was there all along. */
  born: number;
}

/** Ships shown in one formation; the label counts the rest. */
const MAX_SHOWN = 5;
/** Each hull's length in the system view: a capital ship is bigger, but never planet-sized. */
const SHIP_LENGTH: Record<string, number> = { hull_small: 0.19, hull_medium: 0.27, hull_large: 0.38 };
const HOSTILE = 0xff4d4d;
const FLEET_ORBIT_SPEED = 0.12;
const FLIGHT_TIME = 2.6;
const ARRIVE_TIME = 0.9;
const COURSE_POINTS = 32;

function bezier(a: THREE.Vector3, c: THREE.Vector3, b: THREE.Vector3, t: number): THREE.Vector3 {
  const u = 1 - t;
  return new THREE.Vector3()
    .addScaledVector(a, u * u)
    .addScaledVector(c, 2 * u * t)
    .addScaledVector(b, t * t);
}

/**
 * The control point for a flight between two places in the system: bowed out
 * sideways, away from the star, so ships swing round it rather than over it,
 * and lifted a little off the plane.
 */
function flightBend(from: THREE.Vector3, to: THREE.Vector3): THREE.Vector3 {
  const mid = new THREE.Vector3().addVectors(from, to).multiplyScalar(0.5);
  const d = from.distanceTo(to);
  const side = new THREE.Vector3(-(to.z - from.z), 0, to.x - from.x).normalize();
  // Of the two sides, the one away from the star; for a path through the star, either.
  if (side.dot(mid) < 0) side.negate();
  const near = Math.max(0, 1 - Math.hypot(mid.x, mid.z) / (d * 0.5 + 1e-6));
  return mid.addScaledVector(side, d * (0.18 + 0.5 * near)).setY(mid.y + d * 0.06);
}

function easeOutBack(t: number): number {
  const c = 1.7;
  return 1 + (c + 1) * (t - 1) ** 3 + c * (t - 1) ** 2;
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
  /** The fleets shown, rebuilt whenever they change. */
  private fleets = new Map<FleetId, FleetObjects>();
  /** No fleets shown yet: the first ones are already here rather than arriving. */
  private firstFleets = true;
  private now = 0;
  private readonly edgeRadius: number;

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
    this.edgeRadius = orbitRadius(outer) + 2.2;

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

  /**
   * Show these fleets as small formations of their ships: circling the planet
   * they orbit, or waiting at the edge of the system where the lanes arrive.
   * A fleet that changed place since the last call flies there; one that is
   * new arrives with a flash.
   */
  setFleets(fleets: readonly OrbitFleet[]): void {
    const before = this.fleets;
    this.fleets = new Map();
    const atPlanet = new Map<PlanetId, OrbitFleet[]>();
    const atEdge: OrbitFleet[] = [];
    for (const f of fleets) {
      if (f.orbit !== null && this.find(f.orbit)) atPlanet.set(f.orbit, [...(atPlanet.get(f.orbit) ?? []), f]);
      else atEdge.push(f);
    }
    const place = (f: OrbitFleet, slot: number, slots: number) => {
      const old = before.get(f.id);
      const objects = this.fleetObjects(f, slot, slots);
      if (old) {
        objects.heading = old.heading;
        objects.root.position.copy(old.root.position);
        objects.placed = old.placed;
        objects.born = old.born;
        // Somewhere else now: fly there from where it was seen last.
        const moved = (old.fleet.orbit ?? -1) !== (f.orbit ?? -1);
        objects.flight = moved && old.placed ? { from: old.root.position.clone(), start: this.now } : old.flight;
      } else if (!this.firstFleets) {
        objects.born = this.now;
      }
      this.fleets.set(f.id, objects);
    };
    for (const list of atPlanet.values()) list.forEach((f, i) => place(f, i, list.length));
    atEdge.forEach((f, i) => place(f, i, atEdge.length));
    for (const old of before.values()) this.removeFleet(old);
    this.firstFleets = false;
  }

  private fleetObjects(f: OrbitFleet, slot: number, slots: number): FleetObjects {
    const root = new THREE.Group();
    root.userData.fleet = f.id;
    const ships = new THREE.Group();
    root.add(ships);

    // A loose arrowhead: the lead ship, then pairs behind it.
    const looks = f.ships.slice(0, MAX_SHOWN);
    const spacing = Math.max(...looks.map((l) => SHIP_LENGTH[l.hull] ?? 0.2), 0.2);
    const spots = looks.map((_, i) => {
      const rank = Math.ceil(i / 2);
      const side = i === 0 ? 0 : i % 2 === 1 ? 1 : -1;
      return new THREE.Vector3(-rank * spacing * 0.95, 0, side * rank * spacing * 0.8);
    });
    const centre = spots.reduce((c, p) => c.add(p), new THREE.Vector3()).divideScalar(Math.max(1, spots.length));
    let extent = 0;
    looks.forEach((look, i) => {
      const model = shipModel(look, f.color);
      model.scale.multiplyScalar((SHIP_LENGTH[look.hull] ?? 0.2) / (HULL_LENGTH[look.hull] ?? 2.3));
      model.position.copy(spots[i]!.sub(centre));
      extent = Math.max(extent, model.position.length() + (SHIP_LENGTH[look.hull] ?? 0.2) / 2);
      ships.add(model);
    });

    // A ring underneath in the empire's colour, red for an enemy, bright when selected.
    const radius = Math.max(0.2, extent + 0.06);
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(radius, radius + (f.selected ? 0.05 : 0.03), 48),
      new THREE.MeshBasicMaterial({
        color: f.hostile ? HOSTILE : f.color,
        transparent: true,
        opacity: f.selected ? 0.95 : 0.4,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
      }),
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = -0.06;
    root.add(ring);

    const flash = new THREE.Sprite(
      new THREE.SpriteMaterial({ map: glowTexture(), color: 0xcfe2ff, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0 }),
    );
    flash.scale.setScalar(radius * 6);
    root.add(flash);

    const label = document.createElement("div");
    label.className = `fleet-label${f.selected ? " selected" : ""}${f.hostile ? " hostile" : ""}`;
    label.style.color = hex(f.color);
    const name = document.createElement("span");
    name.textContent = f.bound !== null ? `${f.name} →` : f.name;
    label.append(name);
    if (f.ships.length > 1) {
      const count = document.createElement("span");
      count.className = "fleet-count";
      count.textContent = `×${f.ships.length}`;
      label.append(count);
    }
    if (f.health < 1) {
      const bar = document.createElement("div");
      bar.className = "fleet-hp";
      const fill = document.createElement("i");
      fill.style.width = `${Math.round(Math.max(0, f.health) * 100)}%`;
      if (f.health < 0.35) fill.className = "low";
      bar.append(fill);
      label.append(bar);
    }
    const labelObj = new CSS2DObject(label);
    labelObj.position.set(0, 0.16, 0);
    labelObj.center.set(0.5, 1);
    root.add(labelObj);

    let course: THREE.Line | null = null;
    if (f.bound !== null && f.mine) {
      course = new THREE.Line(
        new THREE.BufferGeometry().setFromPoints(Array.from({ length: COURSE_POINTS }, () => new THREE.Vector3())),
        new THREE.LineDashedMaterial({ color: f.color, dashSize: 0.16, gapSize: 0.11, transparent: true, opacity: 0.85, depthWrite: false }),
      );
      course.frustumCulled = false;
      this.scene.add(course);
    }

    this.scene.add(root);
    return { fleet: f, root, ships, ring, flash, label, course, slot, slots, heading: 0, placed: false, flight: null, born: -Infinity };
  }

  private removeFleet(o: FleetObjects): void {
    for (const obj of [o.root, o.course]) {
      if (!obj) continue;
      obj.removeFromParent();
      obj.traverse((x) => {
        if (x instanceof CSS2DObject) x.element.remove();
        if (x instanceof THREE.Mesh || x instanceof THREE.Line) x.geometry.dispose();
        if ((x instanceof THREE.Mesh || x instanceof THREE.Sprite || x instanceof THREE.Line) && x.material instanceof THREE.Material) {
          x.material.dispose();
        }
      });
    }
  }

  /** Where a fleet belongs now, and which way it would face there. */
  private anchor(o: FleetObjects, time: number, out: THREE.Vector3): number {
    const { fleet, slot, slots } = o;
    const planet = this.find(fleet.orbit);
    if (planet) {
      // Its own slow orbit, the fleets at one planet spread round it.
      planet.body.getWorldPosition(out);
      const a = time * FLEET_ORBIT_SPEED + (slot / slots) * Math.PI * 2 + unit(fleet.id) * 0.6;
      const r = planet.radius + 0.55;
      out.x += Math.cos(a) * r;
      out.z += Math.sin(a) * r;
      out.y += 0.04;
      return -a - Math.PI / 2; // nose along the orbit
    }
    // Waiting where the lanes come in, facing the star, rising and falling a little.
    const a = -Math.PI / 2 + (slot - (slots - 1) / 2) * 0.2;
    out.set(Math.cos(a) * this.edgeRadius, Math.sin(time * 1.2 + fleet.id) * 0.05, Math.sin(a) * this.edgeRadius);
    return Math.PI - a;
  }

  private updateFleets(dt: number, time: number): void {
    const target = new THREE.Vector3();
    const camera = this.camera.position;
    const all = [...this.fleets.values()];
    for (const o of all) {
      const { fleet, root, ships } = o;
      let heading = this.anchor(o, time, target);

      // In a system at war, warships turn to face the nearest enemy.
      const enemy = this.nearestFoe(o, all);
      if (enemy && !o.flight) {
        const d = enemy.root.position.clone().sub(target);
        heading = Math.atan2(-d.z, d.x);
      }

      let thrust = 0;
      if (o.flight) {
        const t = Math.min(1, (time - o.flight.start) / FLIGHT_TIME);
        const e = t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2;
        const from = o.flight.from;
        const bend = flightBend(from, target);
        const p = bezier(from, bend, target, e);
        const ahead = bezier(from, bend, target, Math.min(1, e + 0.02));
        root.position.copy(p);
        if (ahead.distanceToSquared(p) > 1e-8) heading = Math.atan2(-(ahead.z - p.z), ahead.x - p.x);
        thrust = Math.sin(t * Math.PI);
        if (t >= 1) o.flight = null;
      } else {
        root.position.copy(target);
      }
      // Turn smoothly rather than snapping, except when first placed.
      let turn = heading - o.heading;
      turn = Math.atan2(Math.sin(turn), Math.cos(turn));
      o.heading += turn * (o.placed ? Math.min(1, dt * 4) : 1);
      o.placed = true;
      ships.rotation.y = o.heading;

      // Never smaller than a few pixels: far away, the whole formation grows.
      const grow = Math.max(1, camera.distanceTo(root.position) / 18);
      // Arriving from a lane: it scales up out of a flash.
      const since = time - o.born;
      const arrive = since < ARRIVE_TIME ? easeOutBack(since / ARRIVE_TIME) : 1;
      root.scale.setScalar(grow * Math.max(0.001, arrive));
      (o.flash.material as THREE.SpriteMaterial).opacity = since < ARRIVE_TIME ? 1 - since / ARRIVE_TIME : 0;

      // Engines burn hotter in flight.
      ships.traverse((x) => {
        if (x instanceof THREE.Sprite && x.userData.engine) x.scale.setScalar(x.userData.engine * 1.6 * (1 + thrust * 1.6));
      });

      const ringMat = o.ring.material as THREE.MeshBasicMaterial;
      if (fleet.hostile) ringMat.opacity = 0.45 + 0.3 * Math.sin(time * 3.2);

      if (o.course) {
        const to = this.find(fleet.bound);
        if (to && !o.flight) {
          o.course.visible = true;
          const end = to.body.getWorldPosition(new THREE.Vector3());
          // Stop short of the planet, at the orbit the fleet will take up.
          const back = root.position.clone().sub(end).setY(0).normalize().multiplyScalar(to.radius + 0.45);
          end.add(back);
          const mid = flightBend(root.position, end);
          const pos = o.course.geometry.attributes.position as THREE.BufferAttribute;
          for (let i = 0; i < COURSE_POINTS; i++) {
            const p = bezier(root.position, mid, end, i / (COURSE_POINTS - 1));
            pos.setXYZ(i, p.x, p.y, p.z);
          }
          pos.needsUpdate = true;
          o.course.computeLineDistances();
          (o.course.material as THREE.LineDashedMaterial).opacity = 0.55 + 0.3 * Math.sin(time * 4);
        } else {
          o.course.visible = false;
        }
      }
    }
  }

  /** The nearest fleet on the other side of a war, if this one is armed and there is one. */
  private nearestFoe(o: FleetObjects, all: readonly FleetObjects[]): FleetObjects | null {
    if (!o.fleet.ships.some((s) => s.role === "warship")) return null;
    let best: FleetObjects | null = null;
    let bestD = Infinity;
    for (const x of all) {
      const foes = o.fleet.hostile ? x.fleet.mine : x.fleet.hostile && o.fleet.mine;
      if (!foes) continue;
      const d = x.root.position.distanceToSquared(o.root.position);
      if (d < bestD) {
        bestD = d;
        best = x;
      }
    }
    return best;
  }

  activate(dom: HTMLElement): void {
    this.controls = new OrbitControls(this.camera, dom);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;
    // Close enough to look a ship over.
    this.controls.minDistance = 1.2;
    this.controls.maxDistance = 60;
  }

  deactivate(): void {
    this.controls?.dispose();
    this.controls = undefined;
    for (const p of this.planets) p.label.style.display = "none";
    for (const o of this.fleets.values()) o.label.style.display = "none";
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
    this.now = time;
    for (const m of this.animated) m.uniforms.uTime!.value = time;
    for (const p of this.planets) {
      p.pivot.rotation.y = p.phase + time * p.speed;
      p.body.rotation.y = time * 0.3;
    }
    this.updateFleets(dt, time);
    const sel = this.find(this.selected);
    if (sel) {
      sel.body.getWorldPosition(this.selectionRing.position);
      this.selectionRing.scale.setScalar(sel.radius * 4 * (1 + 0.06 * Math.sin(time * 4)));
    }
  }

  /** Where a planet is on screen, from -1 to 1 across and up the view; null if it isn't in this system. */
  screenPoint(id: PlanetId): { x: number; y: number } | null {
    const planet = this.find(id);
    if (!planet) return null;
    this.camera.updateMatrixWorld();
    const at = planet.body.getWorldPosition(new THREE.Vector3()).project(this.camera);
    return { x: at.x, y: at.y };
  }

  /** Ships flying between planets, or just arrived and still settling in. */
  busy(): boolean {
    for (const o of this.fleets.values()) if (o.flight || this.now - o.born < ARRIVE_TIME) return true;
    return false;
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
