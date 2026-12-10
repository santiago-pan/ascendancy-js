import type { PlanetKind } from "@game/sim";
import * as THREE from "three";
import { FramePacer, MAX_PIXEL_RATIO } from "./GameRenderer";
import { reducedMotion } from "../game/settings";
import { atmosphereMaterial, makeNebula, planetMaterial } from "./shaders";
import { makeStarfield } from "./textures";

/** Where the world sits on screen: off to the right on the title, in the middle while choosing a species. */
export type Framing = "title" | "setup";

/** Light from the front left, so the lit side faces the menu. */
const LIGHT = new THREE.Vector3(-0.72, 0.32, 0.62).normalize();
/** The planet shader lights from the origin, so the world sits away from it. */
const CENTRE = LIGHT.clone().multiplyScalar(-12);

const FRAMES: Record<Framing, { shift: THREE.Vector2; distance: number }> = {
  title: { shift: new THREE.Vector2(-1.6, -0.05), distance: 4.8 },
  setup: { shift: new THREE.Vector2(0, -0.12), distance: 5.2 },
};

/** The backdrop behind the title and new-game screens: a slowly turning world against the nebula. */
export class TitleScene {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(35, 1, 0.05, 400);
  private readonly world = new THREE.Group();
  private readonly spin = new THREE.Group();
  private readonly clock = new THREE.Clock();
  private readonly resizeObserver: ResizeObserver;
  private material: THREE.ShaderMaterial | null = null;
  private framing: Framing;
  private shift = new THREE.Vector2();
  private distance = 4;
  private time = 0;
  private frame = 0;
  private readonly pacer = new FramePacer();

  constructor(
    private readonly container: HTMLElement,
    kind: PlanetKind,
    seed: number,
    framing: Framing,
  ) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, MAX_PIXEL_RATIO));
    this.renderer.setClearColor(0x03040a);
    container.appendChild(this.renderer.domElement);

    this.scene.add(makeNebula(190, seed + 7), makeStarfield(200, 3000));
    this.world.position.copy(CENTRE);
    // A slight axial tilt reads as a real world.
    this.world.rotation.z = 0.32;
    this.world.add(this.spin);
    this.scene.add(this.world);

    this.framing = framing;
    this.shift.copy(FRAMES[framing].shift);
    this.distance = FRAMES[framing].distance;
    this.setWorld(kind, seed);

    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(container);
    this.resize();
    this.loop();
  }

  setWorld(kind: PlanetKind, seed: number): void {
    for (const child of [...this.spin.children, ...this.world.children.filter((c) => c !== this.spin)]) {
      child.parent?.remove(child);
      disposeTree(child);
    }
    this.material = planetMaterial(kind, seed, 0xfff2d6, null, 0.03);
    this.spin.add(new THREE.Mesh(new THREE.SphereGeometry(1, 160, 112), this.material));
    const air = atmosphereMaterial(kind);
    if (air) this.world.add(new THREE.Mesh(new THREE.SphereGeometry(1.05, 96, 64), air));
    if (kind === "gas") {
      const rings = new THREE.Mesh(
        new THREE.RingGeometry(1.4, 2.25, 128),
        new THREE.MeshBasicMaterial({ color: 0xd8c3a0, side: THREE.DoubleSide, transparent: true, opacity: 0.38, depthWrite: false }),
      );
      rings.rotation.x = -Math.PI / 2 + 0.28;
      this.world.add(rings);
    }
  }

  setFraming(framing: Framing): void {
    this.framing = framing;
  }

  dispose(): void {
    cancelAnimationFrame(this.frame);
    this.resizeObserver.disconnect();
    this.scene.traverse((o) => {
      const m = o as THREE.Mesh;
      m.geometry?.dispose();
      const mat = m.material as THREE.Material | undefined;
      mat?.dispose?.();
    });
    this.renderer.dispose();
    this.renderer.forceContextLoss();
    this.renderer.domElement.remove();
  }

  private loop = (): void => {
    this.frame = requestAnimationFrame(this.loop);
    if (!this.pacer.due()) return;
    const dt = Math.min(this.clock.getDelta(), 0.1);
    const still = reducedMotion();
    if (!still) {
      this.time += dt;
      this.spin.rotation.y += dt * 0.035;
    }
    if (this.material) this.material.uniforms.uTime!.value = this.time;

    // Glide between framings rather than jumping.
    const target = FRAMES[this.framing];
    const k = still ? 1 : 1 - Math.exp(-dt * 2.5);
    this.shift.lerp(target.shift, k);
    this.distance += (target.distance - this.distance) * k;
    const look = CENTRE.clone().add(new THREE.Vector3(this.shift.x, this.shift.y, 0));
    this.camera.position.copy(look).add(new THREE.Vector3(0, 0, this.distance));
    this.camera.lookAt(look);

    this.renderer.render(this.scene, this.camera);
  };

  private resize(): void {
    const { clientWidth: w, clientHeight: h } = this.container;
    if (w === 0 || h === 0) return;
    this.renderer.setSize(w, h);
    this.camera.aspect = w / h;
    // Keep the world whole on a tall screen.
    this.camera.fov = w < h ? 35 * Math.min(1.7, h / w) : 35;
    this.camera.updateProjectionMatrix();
  }
}

function disposeTree(o: THREE.Object3D): void {
  o.traverse((x) => {
    const m = x as THREE.Mesh;
    m.geometry?.dispose();
    (m.material as THREE.Material | undefined)?.dispose?.();
  });
}
