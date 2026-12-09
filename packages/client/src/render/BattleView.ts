import type { PlanetKind } from "@game/content";
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { CSS2DObject } from "three/addons/renderers/CSS2DRenderer.js";
import { planetMaterial, atmosphereMaterial, makeNebula } from "./shaders";
import { glowTexture, makeStarfield, ringTexture } from "./textures";
import { type PickResult, type View, disposeScene } from "./view";

/** One combatant as the battle scene draws it. */
export interface BattleUnit {
  key: string;
  empireId: string;
  kind: "ship" | "colony";
  name: string;
  hull: string | null;
  color: number;
  maxHp: number;
  hp: number;
  shield: number;
  /** For colonies: the planet's look. */
  planet?: { id: number; kind: PlanetKind };
}

/** A shot to animate. */
export interface ShotFx {
  from: string;
  to: string;
  /** The weapon part or building that fired. */
  weapon: string;
  hit: boolean;
  damage: number;
  /** The target's shield when the shot landed. */
  shield: number;
}

/** Sounds the scene asks for as things happen. */
export type BattleSound = "laser" | "ion" | "plasma" | "beam" | "cannon" | "hitHull" | "hitShield" | "explosion" | "silenced";

type WeaponStyle = "laser" | "ion" | "plasma" | "beam" | "cannon";

const WEAPON_STYLE: Record<string, WeaponStyle> = {
  pulse_laser: "laser",
  ion_cannon: "ion",
  plasma_lance: "plasma",
  particle_beam: "beam",
};
const styleOf = (weapon: string): WeaponStyle => WEAPON_STYLE[weapon] ?? "cannon";

const WEAPON_COLOR: Record<WeaponStyle, number> = {
  laser: 0xff4f6d,
  ion: 0x5ce1ff,
  plasma: 0xffa040,
  beam: 0xc9a7ff,
  cannon: 0xffe08a,
};

/** Radius of the shield bubble and pick sphere, by hull. */
const HULL_SIZE: Record<string, number> = { hull_small: 1, hull_medium: 1.6, hull_large: 2.5 };
const sizeOf = (u: BattleUnit) => (u.kind === "colony" ? 3.2 : (HULL_SIZE[u.hull ?? ""] ?? 1.2));

interface UnitObjects {
  unit: BattleUnit;
  root: THREE.Group;
  /** The ship or planet itself, hidden once destroyed. */
  body: THREE.Object3D;
  shieldMat: THREE.ShaderMaterial;
  pick: THREE.Mesh;
  label: HTMLDivElement;
  hpFill: HTMLDivElement;
  shieldText: HTMLSpanElement;
  ring: THREE.Sprite;
  /** Where its guns fire from and shots land, in world space. */
  center: THREE.Vector3;
  radius: number;
  bobPhase: number;
  down: boolean;
  /** Smoke and fire left on a silenced colony. */
  smoke: THREE.Group | null;
}

interface Effect {
  /** Seconds after it was added that it starts. */
  delay: number;
  /** Advance by dt; return false when finished. */
  step(t: number, dt: number): boolean;
  dispose(): void;
  started?: boolean;
  age: number;
  onStart?: () => void;
}

const SHIELD_VERTEX = /* glsl */ `
varying vec3 vNormal;
varying vec3 vView;
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vNormal = normalize(normalMatrix * normal);
  vView = normalize(-mv.xyz);
  gl_Position = projectionMatrix * mv;
}`;

const SHIELD_FRAGMENT = /* glsl */ `
uniform vec3 uColor;
uniform float uFlash;
uniform float uBase;
varying vec3 vNormal;
varying vec3 vView;
void main() {
  float rim = pow(1.0 - abs(dot(vNormal, vView)), 2.2);
  float a = rim * (uBase + uFlash) + uFlash * 0.18;
  gl_FragColor = vec4(uColor * (0.6 + rim), a);
}`;

/**
 * The battle in 3D: each side's ships in formation facing the others, any
 * colonies behind them, and the shots of each round as bolts, beams and
 * explosions. Picking returns combatants.
 */
export class BattleView implements View {
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(45, 1, 0.1, 800);
  private controls: OrbitControls | undefined;
  private readonly units = new Map<string, UnitObjects>();
  private readonly animated: THREE.ShaderMaterial[] = [];
  private effects: Effect[] = [];
  private readonly aimGroup = new THREE.Group();
  private hovered: string | null = null;
  private selected: string | null = null;
  private clock = 0;
  private shake = 0;
  private readonly flashLight = new THREE.PointLight(0xffc080, 0, 40, 1.6);
  /** Resolves the round being played, once its effects are done. */
  private roundDone: (() => void) | null = null;
  /** How everyone stands once the round being played is over. */
  private roundEnd: { hp: Readonly<Record<string, number>>; shield: Readonly<Record<string, number>> } | null = null;
  /** Reduced motion: no camera shake, shorter effects. */
  calm = false;
  onSound: (s: BattleSound, at: string) => void = () => {};

  constructor(units: readonly BattleUnit[], sides: readonly string[], star: { color: number; scale: number }, seed: number) {
    this.scene.background = new THREE.Color(0x02030a);
    this.scene.add(makeNebula(300, seed), makeStarfield(320, 3000));

    // The system's star, far off to one side: the light everything is lit by.
    const sun = new THREE.Sprite(
      new THREE.SpriteMaterial({ map: glowTexture(), color: star.color, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }),
    );
    const sunAt = new THREE.Vector3(-110, 45, -160);
    sun.position.copy(sunAt);
    sun.scale.setScalar(70 * star.scale);
    const core = sun.clone();
    core.material = (sun.material as THREE.SpriteMaterial).clone();
    (core.material as THREE.SpriteMaterial).color.set(0xffffff);
    core.scale.setScalar(18 * star.scale);
    this.scene.add(sun, core);
    const light = new THREE.DirectionalLight(star.color, 2.4);
    light.position.copy(sunAt);
    this.scene.add(light, new THREE.AmbientLight(0x6070a0, 0.55), new THREE.HemisphereLight(0x8090ff, 0x201008, 0.5));
    this.scene.add(this.flashLight, this.aimGroup);

    this.layout(units, sides, star.color);
    this.camera.position.set(0, 17, 30);
    this.camera.lookAt(0, 0, 0);
  }

  /** Each side on its own bearing round the centre, ships in ranks facing in, colonies behind. */
  private layout(units: readonly BattleUnit[], sides: readonly string[], starColor: number): void {
    const n = Math.max(2, sides.length);
    sides.forEach((empireId, i) => {
      // The first side (the player's) on the left, facing right.
      const angle = Math.PI + (i * Math.PI * 2) / n;
      const out = new THREE.Vector3(Math.cos(angle), 0, Math.sin(angle));
      const across = new THREE.Vector3(-out.z, 0, out.x);
      const mine = units.filter((u) => u.empireId === empireId);
      const ships = mine.filter((u) => u.kind === "ship");
      const colonies = mine.filter((u) => u.kind === "colony");
      const perRank = ships.length <= 3 ? ships.length : Math.ceil(ships.length / Math.ceil(ships.length / 4));
      ships.forEach((u, j) => {
        const rank = Math.floor(j / Math.max(1, perRank));
        const file = j % Math.max(1, perRank);
        const inRank = Math.min(perRank, ships.length - rank * perRank);
        const spacing = 3.4;
        const pos = out
          .clone()
          .multiplyScalar(9 + rank * 3.6)
          .add(across.clone().multiplyScalar((file - (inRank - 1) / 2) * spacing))
          .add(new THREE.Vector3(0, ((j * 37) % 7) * 0.25 - 0.75, 0));
        this.addUnit(u, pos, out.clone().negate(), starColor);
      });
      colonies.forEach((u, j) => {
        const back = ships.length > 0 ? 22 : 13;
        const pos = out
          .clone()
          .multiplyScalar(back)
          .add(across.clone().multiplyScalar((j - (colonies.length - 1) / 2) * 9))
          .add(new THREE.Vector3(0, -2, 0));
        this.addUnit(u, pos, out.clone().negate(), starColor);
      });
    });
  }

  private addUnit(u: BattleUnit, pos: THREE.Vector3, facing: THREE.Vector3, starColor: number): void {
    const root = new THREE.Group();
    root.position.copy(pos);
    const radius = sizeOf(u);
    let body: THREE.Object3D;
    if (u.kind === "colony") {
      const kind = u.planet?.kind ?? "terran";
      const mat = planetMaterial(kind, u.planet?.id ?? 0, starColor, u.color);
      this.animated.push(mat);
      const planet = new THREE.Mesh(new THREE.SphereGeometry(radius, 64, 48), mat);
      const air = atmosphereMaterial(kind);
      if (air) {
        const shell = new THREE.Mesh(new THREE.SphereGeometry(radius * 1.06, 48, 32), air);
        shell.raycast = () => {};
        planet.add(shell);
      }
      body = planet;
    } else {
      body = shipModel(u.hull ?? "hull_small", u.color);
      // Point the nose (+x) along `facing`.
      body.quaternion.setFromUnitVectors(new THREE.Vector3(1, 0, 0), facing);
    }
    root.add(body);

    const shieldMat = new THREE.ShaderMaterial({
      vertexShader: SHIELD_VERTEX,
      fragmentShader: SHIELD_FRAGMENT,
      uniforms: { uColor: { value: new THREE.Color(0x7fd8ff) }, uFlash: { value: 0 }, uBase: { value: u.shield > 0 ? 0.12 : 0 } },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const shield = new THREE.Mesh(new THREE.SphereGeometry(radius * 1.25, 32, 24), shieldMat);
    shield.raycast = () => {};
    root.add(shield);

    const pick = new THREE.Mesh(new THREE.SphereGeometry(radius * 1.1, 12, 8), new THREE.MeshBasicMaterial({ visible: false }));
    pick.userData.key = u.key;
    root.add(pick);

    const ring = new THREE.Sprite(
      new THREE.SpriteMaterial({ map: ringTexture(), color: 0xffffff, depthWrite: false, transparent: true, opacity: 0 }),
    );
    ring.scale.setScalar(radius * 3.2);
    root.add(ring);

    const label = document.createElement("div");
    label.className = `battle-label ${u.kind}`;
    const name = document.createElement("div");
    name.className = "battle-label-name";
    name.textContent = u.kind === "colony" ? u.name : u.name.split(" · ")[0]!;
    name.style.color = `#${u.color.toString(16).padStart(6, "0")}`;
    const bar = document.createElement("div");
    bar.className = "battle-label-bar";
    const hpFill = document.createElement("div");
    bar.appendChild(hpFill);
    const shieldText = document.createElement("span");
    shieldText.className = "battle-label-shield";
    label.append(name, bar, shieldText);
    const labelObj = new CSS2DObject(label);
    labelObj.position.set(0, radius * 1.35 + 0.4, 0);
    labelObj.center.set(0.5, 1);
    root.add(labelObj);

    this.scene.add(root);
    const objects: UnitObjects = {
      unit: { ...u },
      root,
      body,
      shieldMat,
      pick,
      label,
      hpFill,
      shieldText,
      ring,
      center: pos.clone(),
      radius,
      bobPhase: ((u.key.charCodeAt(1) ?? 0) * 1.7) % 6.28,
      down: false,
      smoke: null,
    };
    this.units.set(u.key, objects);
    this.paintLabel(objects);
  }

  private paintLabel(o: UnitObjects): void {
    const pct = o.unit.maxHp > 0 ? Math.max(0, o.unit.hp / o.unit.maxHp) : 0;
    o.hpFill.style.width = `${pct * 100}%`;
    o.hpFill.style.background = pct > 0.5 ? "#80ed99" : pct > 0.2 ? "#ffd166" : "#ff6b6b";
    o.shieldText.textContent = o.unit.shield > 0 ? `◈ ${o.unit.shield}` : "";
    o.label.classList.toggle("down", o.down);
    o.shieldMat.uniforms.uBase!.value = o.unit.shield > 0 && !o.down ? 0.12 : 0;
  }

  /** Show everyone as they stand, without animation: for jumping about in a replay. */
  setState(hp: Readonly<Record<string, number>>, shield: Readonly<Record<string, number>>): void {
    this.clearEffects();
    for (const o of this.units.values()) {
      o.unit.hp = hp[o.unit.key] ?? o.unit.hp;
      o.unit.shield = shield[o.unit.key] ?? o.unit.shield;
      const down = o.unit.hp <= 0;
      if (down !== o.down) {
        o.down = down;
        if (o.unit.kind === "ship") o.body.visible = !down;
        else this.setSmoke(o, down);
      }
      this.paintLabel(o);
    }
  }

  setSelected(key: string | null): void {
    this.selected = key;
    this.paintRings();
  }

  setHovered(key: string | null): void {
    this.hovered = key;
    this.paintRings();
  }

  private paintRings(): void {
    for (const o of this.units.values()) {
      const m = o.ring.material as THREE.SpriteMaterial;
      if (o.unit.key === this.selected) {
        m.opacity = 0.95;
        m.color.set(0xffffff);
      } else if (o.unit.key === this.hovered && !o.down) {
        m.opacity = 0.5;
        m.color.set(o.unit.color);
      } else m.opacity = 0;
    }
  }

  /** Dashed lines from each gun to its target, while orders are given. `bright` lines belong to the selected ship. */
  setAim(lines: readonly { from: string; to: string; weapon: string; bright: boolean }[]): void {
    for (const child of [...this.aimGroup.children]) {
      child.removeFromParent();
      const l = child as THREE.Line;
      l.geometry.dispose();
      (l.material as THREE.Material).dispose();
    }
    const seen = new Map<string, number>();
    for (const line of lines) {
      const a = this.units.get(line.from);
      const b = this.units.get(line.to);
      if (!a || !b) continue;
      // Spread several lines between the same pair so each gun shows.
      const pair = `${line.from}>${line.to}`;
      const k = seen.get(pair) ?? 0;
      seen.set(pair, k + 1);
      const lift = new THREE.Vector3(0, 0.35 * k, 0);
      const start = a.center.clone().add(lift);
      const end = b.center.clone().add(lift);
      const mid = start.clone().lerp(end, 0.5).add(new THREE.Vector3(0, 1.5 + k * 0.4, 0));
      const curve = new THREE.QuadraticBezierCurve3(start, mid, end);
      const geo = new THREE.BufferGeometry().setFromPoints(curve.getPoints(32));
      const mat = new THREE.LineDashedMaterial({
        color: WEAPON_COLOR[styleOf(line.weapon)],
        dashSize: 0.5,
        gapSize: 0.35,
        transparent: true,
        opacity: line.bright ? 0.95 : 0.35,
        depthWrite: false,
      });
      const l = new THREE.Line(geo, mat);
      l.computeLineDistances();
      this.aimGroup.add(l);
    }
  }

  /**
   * Play one round: every shot, then the explosions of whatever it destroyed.
   * `hp` and `shield` are everyone's after the round. Resolves when it's over.
   */
  playRound(shots: readonly ShotFx[], hp: Readonly<Record<string, number>>, shield: Readonly<Record<string, number>>, speed = 1): Promise<void> {
    this.setAim([]);
    this.clearEffects();
    this.roundEnd = { hp, shield };
    const spread = this.calm ? 0.6 : Math.min(2.2, 0.9 + shots.length * 0.05);
    // Each shooter fires its guns in a short volley, shooters staggered over the round.
    const shooters = [...new Set(shots.map((s) => s.from))];
    const startOf = new Map(shooters.map((k, i) => [k, (i / Math.max(1, shooters.length)) * spread + Math.random() * 0.15]));
    const gunIndex = new Map<string, number>();
    let last = 0;
    for (const shot of shots) {
      const a = this.units.get(shot.from);
      const b = this.units.get(shot.to);
      if (!a || !b) continue;
      const i = gunIndex.get(shot.from) ?? 0;
      gunIndex.set(shot.from, i + 1);
      const at = (startOf.get(shot.from)! + i * 0.12) / speed;
      const travel = this.addShot(a, b, shot, at, speed);
      last = Math.max(last, at + travel);
    }
    // Then whatever went down.
    const boom = last + 0.15 / speed;
    let end = boom;
    for (const o of this.units.values()) {
      const after = hp[o.unit.key];
      if (after === undefined) continue;
      if (after <= 0 && !o.down) {
        this.addEffect(boom, () => this.destroy(o));
        end = boom + (this.calm ? 0.4 : 1.4) / speed;
      }
    }
    // Labels catch up as hits land; this squares them with the sim at the end.
    this.addEffect(end, () => {
      for (const o of this.units.values()) {
        o.unit.hp = hp[o.unit.key] ?? o.unit.hp;
        o.unit.shield = shield[o.unit.key] ?? o.unit.shield;
        this.paintLabel(o);
      }
    });
    return new Promise((resolve) => {
      this.roundDone = resolve;
      this.addEffect(end + 0.2 / speed, () => {
        this.roundEnd = null;
        const done = this.roundDone;
        this.roundDone = null;
        done?.();
      });
    });
  }

  /** Finish the round being played at once. */
  skip(): void {
    const end = this.roundEnd;
    this.roundEnd = null;
    if (end) this.setState(end.hp, end.shield);
    else this.clearEffects();
    const done = this.roundDone;
    this.roundDone = null;
    done?.();
  }

  private clearEffects(): void {
    for (const e of this.effects) e.dispose();
    this.effects = [];
  }

  /** Something that just happens at a moment. */
  private addEffect(delay: number, run: () => void): void {
    this.effects.push({ delay, age: 0, onStart: run, step: () => false, dispose: () => {} });
  }

  /** A shot from a to b: returns how long it takes to arrive. */
  private addShot(a: UnitObjects, b: UnitObjects, shot: ShotFx, at: number, speed: number): number {
    const style = styleOf(shot.weapon);
    const color = WEAPON_COLOR[style];
    const from = a.center.clone().add(randomIn(a.radius * 0.4));
    // A miss passes close by and carries on.
    const aim = b.center.clone().add(randomIn(b.radius * 0.5));
    const to = shot.hit
      ? aim
      : aim.clone().add(aim.clone().sub(from).normalize().multiplyScalar(8)).add(randomIn(b.radius * 1.6 + 1));
    const travel =
      (style === "beam" ? 0.5 : style === "plasma" ? 0.7 : style === "cannon" ? 0.45 : style === "ion" ? 0.3 : 0.28) / speed;
    const sound = style === "cannon" ? "cannon" : style;
    const impact = () => {
      if (!shot.hit) return;
      if (b.down) return;
      b.unit.hp = Math.max(0, b.unit.hp - shot.damage);
      this.paintLabel(b);
      const shielded = shot.shield > 0;
      if (shielded) this.flashShield(b, style === "ion" ? 1.6 : 1);
      this.sparks(aim, shielded ? 0x9fe6ff : color, style === "plasma" || style === "beam" ? 1.6 : 1);
      this.damageNumber(b, shot.damage, shielded);
      this.onSound(shielded ? "hitShield" : "hitHull", b.unit.key);
      if (!this.calm && b.unit.kind === "ship") this.shake = Math.max(this.shake, Math.min(0.3, shot.damage / 60));
    };
    let fx: THREE.Object3D;
    let step: (t: number) => void;
    let fade: number;
    const geos: THREE.BufferGeometry[] = [];
    const mats: THREE.Material[] = [];
    if (style === "beam") {
      // A beam: on at once, thickest in the middle of its life.
      const dir = to.clone().sub(from);
      const len = dir.length();
      const geo = new THREE.CylinderGeometry(1, 1, len, 8, 1, true);
      geo.translate(0, len / 2, 0);
      geo.rotateX(Math.PI / 2);
      const mat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false });
      const core = new THREE.Mesh(geo, mat);
      const glowMat = mat.clone();
      glowMat.opacity = 0.25;
      const glow = new THREE.Mesh(geo, glowMat);
      glow.scale.set(3, 3, 1);
      const g = new THREE.Group();
      g.add(core, glow);
      g.position.copy(from);
      g.lookAt(to);
      geos.push(geo);
      mats.push(mat, glowMat);
      fx = g;
      fade = travel + 0.25 / speed;
      step = (t) => {
        const life = Math.min(1, t / fade);
        const w = Math.sin(life * Math.PI) * 0.12 + 0.02;
        core.scale.set(w, w, 1);
        glow.scale.set(w * 3.2, w * 3.2, 1);
      };
    } else if (style === "ion") {
      // A crackling arc that jumps across.
      const pts = jagged(from, to, 14, 0.5);
      const geo = new THREE.BufferGeometry().setFromPoints(pts);
      const mat = new THREE.LineBasicMaterial({ color, transparent: true, opacity: 1, blending: THREE.AdditiveBlending, depthWrite: false });
      const line = new THREE.Line(geo, mat);
      geos.push(geo);
      mats.push(mat);
      fx = line;
      fade = travel + 0.15 / speed;
      step = (t) => {
        const p = jagged(from, to, 14, 0.5);
        geo.setFromPoints(p);
        const shown = Math.min(1, t / travel);
        geo.setDrawRange(0, Math.max(2, Math.ceil(shown * p.length)));
        mat.opacity = t > travel ? Math.max(0, 1 - (t - travel) / (fade - travel)) : 1;
      };
    } else {
      // A bolt that flies: thin and long for lasers, a fat ball for plasma and colony guns.
      const ball = style !== "laser";
      const sprite = new THREE.Sprite(
        new THREE.SpriteMaterial({ map: glowTexture(), color, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }),
      );
      sprite.scale.setScalar(ball ? (style === "plasma" ? 1.6 : 1.2) : 0.7);
      mats.push(sprite.material);
      const g = new THREE.Group();
      g.add(sprite);
      if (!ball) {
        const geo = new THREE.CylinderGeometry(0.05, 0.05, 1.4, 6, 1, true);
        geo.rotateX(Math.PI / 2);
        const mat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false });
        const streak = new THREE.Mesh(geo, mat);
        const haloMat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.6, blending: THREE.AdditiveBlending, depthWrite: false });
        const halo = new THREE.Mesh(geo, haloMat);
        halo.scale.set(3, 3, 1.1);
        g.add(streak, halo);
        geos.push(geo);
        mats.push(mat, haloMat);
      }
      g.position.copy(from);
      g.lookAt(to);
      fx = g;
      fade = travel;
      step = (t) => {
        const p = Math.min(1, t / travel);
        g.position.lerpVectors(from, to, p);
        if (ball) sprite.scale.setScalar((style === "plasma" ? 1.6 : 1.2) * (0.9 + 0.2 * Math.sin(t * 40)));
      };
    }
    let landed = false;
    this.effects.push({
      delay: at,
      age: 0,
      onStart: () => {
        this.scene.add(fx);
        this.muzzle(from, color);
        this.onSound(sound, a.unit.key);
      },
      step: (t) => {
        step(t);
        if (!landed && t >= travel) {
          landed = true;
          impact();
        }
        return t < fade;
      },
      dispose: () => {
        fx.removeFromParent();
        geos.forEach((g) => g.dispose());
        mats.forEach((m) => m.dispose());
      },
    });
    return travel;
  }

  private muzzle(at: THREE.Vector3, color: number): void {
    const s = new THREE.Sprite(
      new THREE.SpriteMaterial({ map: glowTexture(), color, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }),
    );
    s.position.copy(at);
    this.scene.add(s);
    this.timed(0.18, (p) => {
      s.scale.setScalar(0.6 + p * 1.2);
      s.material.opacity = 1 - p;
    }, () => {
      s.removeFromParent();
      s.material.dispose();
    });
  }

  private flashShield(o: UnitObjects, strength: number): void {
    const u = o.shieldMat.uniforms.uFlash!;
    u.value = Math.max(u.value as number, 0.9 * strength);
  }

  private sparks(at: THREE.Vector3, color: number, scale: number): void {
    const count = Math.round(6 * scale);
    const geo = new THREE.BufferGeometry();
    const pos = new Float32Array(count * 3);
    const vel: THREE.Vector3[] = [];
    for (let i = 0; i < count; i++) {
      pos.set([at.x, at.y, at.z], i * 3);
      vel.push(randomIn(1).normalize().multiplyScalar(4 + Math.random() * 6));
    }
    geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    const mat = new THREE.PointsMaterial({
      color,
      size: 0.35 * scale,
      map: glowTexture(),
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const pts = new THREE.Points(geo, mat);
    const flash = new THREE.Sprite(
      new THREE.SpriteMaterial({ map: glowTexture(), color, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }),
    );
    flash.position.copy(at);
    this.scene.add(pts, flash);
    this.timed(0.5, (p, dt) => {
      const a = geo.getAttribute("position") as THREE.BufferAttribute;
      for (let i = 0; i < count; i++) {
        a.setXYZ(i, a.getX(i) + vel[i]!.x * dt, a.getY(i) + vel[i]!.y * dt, a.getZ(i) + vel[i]!.z * dt);
      }
      a.needsUpdate = true;
      mat.opacity = 1 - p;
      flash.scale.setScalar(1.6 * scale * (1 - p));
    }, () => {
      pts.removeFromParent();
      flash.removeFromParent();
      geo.dispose();
      mat.dispose();
      flash.material.dispose();
    });
  }

  private damageNumber(o: UnitObjects, damage: number, shielded: boolean): void {
    const el = document.createElement("div");
    el.className = `battle-damage${shielded ? " shielded" : ""}`;
    el.textContent = `−${damage}`;
    const obj = new CSS2DObject(el);
    const start = o.center.clone().add(new THREE.Vector3((Math.random() - 0.5) * o.radius, o.radius * 0.6, 0));
    obj.position.copy(start);
    this.scene.add(obj);
    this.timed(1.1, (p) => {
      obj.position.y = start.y + p * 1.6;
      el.style.opacity = String(1 - p * p);
    }, () => {
      obj.removeFromParent();
      el.remove();
    });
  }

  /** A ship blows apart; a colony's guns fall silent under smoke. */
  private destroy(o: UnitObjects): void {
    o.down = true;
    o.unit.hp = 0;
    this.paintLabel(o);
    if (o.unit.kind === "colony") {
      this.setSmoke(o, true);
      this.sparks(o.center.clone().add(new THREE.Vector3(0, o.radius * 0.8, 0)), 0xff8844, 2);
      this.onSound("silenced", o.unit.key);
      return;
    }
    this.onSound("explosion", o.unit.key);
    if (!this.calm) this.shake = 0.6;
    this.flashLight.position.copy(o.center);
    this.flashLight.intensity = 40;
    this.flashLight.color.set(0xffb070);
    const center = o.center.clone();
    const size = o.radius;

    // Fireballs, then a shock ring.
    for (let i = 0; i < 5; i++) {
      const s = new THREE.Sprite(
        new THREE.SpriteMaterial({
          map: glowTexture(),
          color: i === 0 ? 0xffffff : [0xffd27a, 0xff9040, 0xff5a2a, 0xffb050][i % 4]!,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
          transparent: true,
        }),
      );
      const offset = i === 0 ? new THREE.Vector3() : randomIn(size * 0.8);
      s.position.copy(center).add(offset);
      this.scene.add(s);
      const grow = size * (i === 0 ? 7 : 3.5 + Math.random() * 2);
      const delay = i * 0.06;
      this.timed(0.9 + delay, (p) => {
        const q = Math.max(0, (p * (0.9 + delay) - delay) / 0.9);
        s.scale.setScalar(grow * (0.2 + q));
        s.material.opacity = q <= 0 ? 0 : 1 - q;
      }, () => {
        s.removeFromParent();
        s.material.dispose();
      });
    }
    const ringGeo = new THREE.RingGeometry(0.8, 1, 48);
    const ringMat = new THREE.MeshBasicMaterial({ color: 0xffc890, transparent: true, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false });
    const ring = new THREE.Mesh(ringGeo, ringMat);
    ring.position.copy(center);
    ring.rotation.x = -Math.PI / 2 + (Math.random() - 0.5) * 0.6;
    this.scene.add(ring);
    this.timed(0.8, (p) => {
      ring.scale.setScalar(size * (1 + p * 7));
      ringMat.opacity = 0.8 * (1 - p);
    }, () => {
      ring.removeFromParent();
      ringGeo.dispose();
      ringMat.dispose();
    });

    // The hull breaks into tumbling pieces.
    o.body.visible = false;
    const pieceMat = new THREE.MeshStandardMaterial({ color: 0x6d7484, metalness: 0.6, roughness: 0.5, emissive: 0xff5a20, emissiveIntensity: 0.8, transparent: true });
    const pieces: { m: THREE.Mesh; v: THREE.Vector3; spin: THREE.Vector3 }[] = [];
    const n = Math.round(6 + size * 4);
    for (let i = 0; i < n; i++) {
      const g = new THREE.BoxGeometry(0.15 + Math.random() * 0.35 * size, 0.08 + Math.random() * 0.15, 0.1 + Math.random() * 0.3 * size);
      const m = new THREE.Mesh(g, pieceMat);
      m.position.copy(center).add(randomIn(size * 0.4));
      this.scene.add(m);
      pieces.push({ m, v: randomIn(1).normalize().multiplyScalar(1.5 + Math.random() * 4), spin: randomIn(8) });
    }
    this.timed(2.6, (p, dt) => {
      for (const piece of pieces) {
        piece.m.position.addScaledVector(piece.v, dt);
        piece.v.multiplyScalar(1 - dt * 0.6);
        piece.m.rotation.x += piece.spin.x * dt;
        piece.m.rotation.y += piece.spin.y * dt;
      }
      pieceMat.emissiveIntensity = 0.8 * Math.max(0, 1 - p * 2);
      pieceMat.opacity = 1 - p * p;
    }, () => {
      for (const piece of pieces) {
        piece.m.removeFromParent();
        piece.m.geometry.dispose();
      }
      pieceMat.dispose();
    });
  }

  private setSmoke(o: UnitObjects, on: boolean): void {
    if (!on) {
      if (o.smoke) {
        o.smoke.removeFromParent();
        disposeScene(o.smoke);
        o.smoke = null;
      }
      return;
    }
    if (o.smoke) return;
    const g = new THREE.Group();
    for (let i = 0; i < 4; i++) {
      const fire = new THREE.Sprite(
        new THREE.SpriteMaterial({ map: glowTexture(), color: 0xff6a2a, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0.8 }),
      );
      const dir = randomIn(1).normalize();
      if (dir.y < 0) dir.y = -dir.y;
      fire.position.copy(dir.multiplyScalar(o.radius * 1.01));
      fire.scale.setScalar(0.9);
      fire.userData.flicker = Math.random() * 6;
      g.add(fire);
    }
    o.smoke = g;
    o.root.add(g);
  }

  /** An effect that runs for `length` seconds from now, given its progress 0..1. */
  private timed(length: number, update: (p: number, dt: number) => void, end: () => void): void {
    this.effects.push({
      delay: 0,
      age: 0,
      started: true,
      step: (t, dt) => {
        update(Math.min(1, t / length), dt);
        return t < length;
      },
      dispose: end,
    });
  }

  activate(dom: HTMLElement): void {
    this.controls = new OrbitControls(this.camera, dom);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;
    this.controls.minDistance = 8;
    this.controls.maxDistance = 90;
    this.controls.maxPolarAngle = Math.PI * 0.85;
  }

  deactivate(): void {
    this.controls?.dispose();
    this.controls = undefined;
    for (const o of this.units.values()) o.label.style.display = "none";
  }

  update(dt: number, time: number): void {
    this.clock += dt;
    // Shake by nudging the target, not the camera, so orbit controls keep working.
    if (this.controls) {
      const s = this.shake;
      this.controls.target.set((Math.random() - 0.5) * s, (Math.random() - 0.5) * s, (Math.random() - 0.5) * s);
      this.controls.update(dt);
    }
    this.shake = Math.max(0, this.shake - dt * 1.8);
    this.flashLight.intensity = Math.max(0, this.flashLight.intensity - dt * 70);
    for (const m of this.animated) m.uniforms.uTime!.value = time;
    for (const o of this.units.values()) {
      if (o.unit.kind === "ship") {
        o.root.position.y = o.center.y + Math.sin(this.clock * 0.9 + o.bobPhase) * 0.12;
        o.root.rotation.z = Math.sin(this.clock * 0.6 + o.bobPhase) * 0.03;
      } else {
        o.body.rotation.y = time * 0.05;
        if (o.smoke) for (const f of o.smoke.children) (f as THREE.Sprite).material.opacity = 0.55 + 0.35 * Math.sin(this.clock * 9 + f.userData.flicker);
      }
      const flash = o.shieldMat.uniforms.uFlash!;
      flash.value = Math.max(0, (flash.value as number) - dt * 2.2);
    }

    // Effects may add effects while they run; those land in the fresh list.
    const current = this.effects;
    this.effects = [];
    const keep: Effect[] = [];
    for (const e of current) {
      e.age += dt;
      if (!e.started) {
        if (e.age < e.delay) {
          keep.push(e);
          continue;
        }
        e.started = true;
        e.onStart?.();
        e.age -= e.delay;
        e.delay = 0;
      }
      if (e.step(e.age, dt)) keep.push(e);
      else e.dispose();
    }
    this.effects = [...keep, ...this.effects];
  }

  pick(raycaster: THREE.Raycaster): PickResult {
    const targets = [...this.units.values()].filter((o) => !o.down || o.unit.kind === "colony").map((o) => o.pick);
    const hit = raycaster.intersectObjects(targets, false)[0];
    return hit ? { kind: "combatant", key: hit.object.userData.key as string } : null;
  }

  dispose(): void {
    this.clearEffects();
    this.deactivate();
    disposeScene(this.scene);
  }
}

function randomIn(r: number): THREE.Vector3 {
  return new THREE.Vector3((Math.random() - 0.5) * 2 * r, (Math.random() - 0.5) * 2 * r, (Math.random() - 0.5) * 2 * r);
}

/** A lightning path from a to b. */
function jagged(a: THREE.Vector3, b: THREE.Vector3, segments: number, amp: number): THREE.Vector3[] {
  const pts: THREE.Vector3[] = [];
  for (let i = 0; i <= segments; i++) {
    const p = a.clone().lerp(b, i / segments);
    if (i > 0 && i < segments) p.add(randomIn(amp));
    pts.push(p);
  }
  return pts;
}

/**
 * A ship built from simple solids, nose along +x: a dart for small hulls, a
 * frigate with side pods for medium, a long capital ship with a tower for
 * large. Hull plates are grey-blue with the empire's colour in the trim.
 */
export function shipModel(hull: string, color: number): THREE.Group {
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
  const cyl = (r: number, h: number) => {
    const c = new THREE.CylinderGeometry(r, r, h, 10);
    c.rotateZ(Math.PI / 2);
    return c;
  };
  const engines: [number, number, number, number][] = [];

  if (hull === "hull_large") {
    add(new THREE.BoxGeometry(4.2, 0.75, 1.3), plate, 0, 0, 0);
    add(cone(0.75, 1.8, 4), plate, 2.95, 0, 0, [Math.PI / 4, 0, 0]);
    add(new THREE.BoxGeometry(3.4, 0.35, 1.9), dark, -0.3, -0.3, 0);
    add(new THREE.BoxGeometry(1.1, 0.9, 0.6), plate, -0.9, 0.75, 0);
    add(new THREE.BoxGeometry(0.6, 0.35, 0.9), dark, -0.7, 1.3, 0);
    add(new THREE.BoxGeometry(3.6, 0.08, 0.08), trim, 0.1, 0.4, 0.66);
    add(new THREE.BoxGeometry(3.6, 0.08, 0.08), trim, 0.1, 0.4, -0.66);
    for (const z of [-0.95, 0.95]) add(cyl(0.32, 2.6), plate, -0.9, -0.1, z);
    for (const x of [1.2, 0.2]) add(new THREE.BoxGeometry(0.4, 0.25, 0.25), dark, x, 0.5, 0);
    engines.push([-2.25, 0, 0, 0.75], [-2.25, -0.1, 0.95, 0.5], [-2.25, -0.1, -0.95, 0.5]);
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
  } else {
    add(cone(0.3, 1.7, 5), plate, 0.25, 0, 0);
    add(new THREE.BoxGeometry(0.75, 0.06, 1.5), dark, -0.25, -0.05, 0);
    add(new THREE.BoxGeometry(0.5, 0.07, 1.25), trim, -0.2, -0.01, 0);
    add(new THREE.BoxGeometry(0.4, 0.38, 0.05), plate, -0.4, 0.2, 0);
    engines.push([-0.65, 0, 0, 0.35]);
  }
  for (const [x, y, z, s] of engines) {
    const flame = new THREE.Sprite(
      new THREE.SpriteMaterial({ map: glowTexture(), color: 0x7fb4ff, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }),
    );
    flame.position.set(x, y, z);
    flame.scale.setScalar(s * 1.6);
    g.add(flame);
  }
  return g;
}
