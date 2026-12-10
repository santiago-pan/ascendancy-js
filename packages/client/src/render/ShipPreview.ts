import * as THREE from "three";
import { FramePacer, MAX_PIXEL_RATIO } from "./GameRenderer";
import { reducedMotion } from "../game/settings";
import { HULL_LENGTH, type ShipLook, shipModel } from "./shipModels";
import { makeStarfield } from "./textures";

const TURN_SPEED = 0.35; // radians a second
const DRAG_TURN = 0.01; // radians a pixel

/**
 * The ship designer's picture of the design being drawn up: its model on a
 * slow turntable, lit like a ship in a system. Drag to turn it by hand.
 */
export class ShipPreview {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(30, 1, 0.1, 400);
  private readonly turntable = new THREE.Group();
  private readonly clock = new THREE.Clock();
  private readonly resizeObserver: ResizeObserver;
  private model: THREE.Group | null = null;
  private key = "";
  private frame = 0;
  private readonly pacer = new FramePacer();
  private time = 0;
  private drag: { x: number; turn: number } | null = null;

  constructor(
    private readonly container: HTMLElement,
    private readonly color: number,
  ) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, MAX_PIXEL_RATIO));
    this.renderer.setClearColor(0x000000, 0);
    container.appendChild(this.renderer.domElement);

    this.scene.add(makeStarfield(120, 1400));
    const sun = new THREE.DirectionalLight(0xfff2dd, 2.6);
    sun.position.set(-6, 8, 7);
    const rim = new THREE.DirectionalLight(0x6f8cff, 1.4);
    rim.position.set(5, -2, -8);
    this.scene.add(sun, rim, new THREE.AmbientLight(0x6070a0, 0.6), new THREE.HemisphereLight(0x8090ff, 0x201008, 0.45));
    this.scene.add(this.turntable);

    const canvas = this.renderer.domElement;
    canvas.addEventListener("pointerdown", this.onPointerDown);
    window.addEventListener("pointermove", this.onPointerMove);
    window.addEventListener("pointerup", this.onPointerUp);

    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(container);
    this.resize();
    this.loop();
  }

  /** Show this design; the same look again changes nothing. */
  setLook(look: ShipLook): void {
    const key = JSON.stringify(look);
    if (key === this.key) return;
    this.pacer.poke();
    this.key = key;
    if (this.model) {
      this.turntable.remove(this.model);
      disposeTree(this.model);
    }
    // Every hull fills the frame the same way, so the eye goes to what's on it.
    // (A holder, since the model's own scale says whether it has a lane drive.)
    this.model = new THREE.Group();
    this.model.add(shipModel(look, this.color));
    this.model.scale.setScalar(4.2 / (HULL_LENGTH[look.hull] ?? 3));
    this.turntable.add(this.model);
  }

  dispose(): void {
    cancelAnimationFrame(this.frame);
    this.resizeObserver.disconnect();
    const canvas = this.renderer.domElement;
    canvas.removeEventListener("pointerdown", this.onPointerDown);
    window.removeEventListener("pointermove", this.onPointerMove);
    window.removeEventListener("pointerup", this.onPointerUp);
    disposeTree(this.scene);
    this.renderer.dispose();
    // Hand the WebGL context back now rather than when it's collected.
    this.renderer.forceContextLoss();
    canvas.remove();
  }

  private resize(): void {
    const w = Math.max(1, this.container.clientWidth);
    const h = Math.max(1, this.container.clientHeight);
    this.renderer.setSize(w, h);
    this.camera.aspect = w / h;
    // Fit a ship about 4.6 units long whichever way it faces, with room to spare on narrow panels.
    const fit = 4.6 / (2 * Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2)) * Math.min(1, this.camera.aspect));
    this.camera.position.set(0, fit * 0.42, fit * 0.92);
    this.camera.lookAt(0, -0.05, 0);
    this.camera.updateProjectionMatrix();
  }

  private loop = (): void => {
    this.frame = requestAnimationFrame(this.loop);
    if (!this.pacer.due()) return;
    const dt = Math.min(0.1, this.clock.getDelta());
    this.time += dt;
    if (!this.drag && !reducedMotion()) this.turntable.rotation.y += dt * TURN_SPEED;
    // Engines breathe, as they do in flight.
    this.model?.traverse((o) => {
      if (o.userData.engine === undefined) return;
      const base = o.userData.engine as number;
      o.scale.setScalar(base * 1.6 * (1 + 0.08 * Math.sin(this.time * 9 + base * 13)));
    });
    this.renderer.render(this.scene, this.camera);
  };

  private onPointerDown = (e: PointerEvent): void => {
    this.pacer.poke();
    this.drag = { x: e.clientX, turn: this.turntable.rotation.y };
  };

  private onPointerMove = (e: PointerEvent): void => {
    if (this.drag) this.pacer.poke();
    if (this.drag) this.turntable.rotation.y = this.drag.turn + (e.clientX - this.drag.x) * DRAG_TURN;
  };

  private onPointerUp = (): void => {
    this.drag = null;
  };
}

function disposeTree(root: THREE.Object3D): void {
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    m.geometry?.dispose();
    const mat = m.material as THREE.Material | THREE.Material[] | undefined;
    if (Array.isArray(mat)) mat.forEach((x) => x.dispose());
    else mat?.dispose();
  });
}
