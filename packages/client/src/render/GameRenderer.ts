import * as THREE from "three";
import { CSS2DRenderer } from "three/addons/renderers/CSS2DRenderer.js";
import type { PickResult, View } from "./view";
import { reducedMotion } from "../game/settings";

export interface RendererCallbacks {
  onHover(result: PickResult): void;
  onClick(result: PickResult): void;
  onDoubleClick(result: PickResult): void;
}

/** Owns the WebGL canvas, the label layer, input picking and the frame loop. Shows one View at a time. */
export class GameRenderer {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly labels = new CSS2DRenderer();
  private readonly raycaster = new THREE.Raycaster();
  private readonly pointer = new THREE.Vector2();
  private readonly clock = new THREE.Clock();
  /** Seconds of animation shown so far. */
  private animTime = 0;
  private readonly resizeObserver: ResizeObserver;
  private view: View | null = null;
  private frame = 0;
  private downAt: { x: number; y: number } | null = null;
  /** What the last click hit. A double-click reuses it, since a click can start a camera move. */
  private lastClick: { result: PickResult; at: number } | null = null;

  constructor(
    private readonly container: HTMLElement,
    private readonly callbacks: RendererCallbacks,
  ) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    container.appendChild(this.renderer.domElement);

    const labelDom = this.labels.domElement;
    labelDom.className = "label-layer";
    container.appendChild(labelDom);

    const canvas = this.renderer.domElement;
    canvas.addEventListener("pointermove", this.onPointerMove);
    canvas.addEventListener("pointerdown", this.onPointerDown);
    canvas.addEventListener("pointerup", this.onPointerUp);
    canvas.addEventListener("dblclick", this.onDoubleClick);
    canvas.addEventListener("pointerleave", this.onPointerLeave);

    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(container);
    this.resize();
    this.loop();
  }

  setView(view: View | null): void {
    if (view === this.view) return;
    this.view?.deactivate();
    this.view = view;
    if (view) {
      view.activate(this.renderer.domElement);
      this.resize();
    }
    this.callbacks.onHover(null);
  }

  dispose(): void {
    cancelAnimationFrame(this.frame);
    this.resizeObserver.disconnect();
    this.view?.deactivate();
    this.renderer.dispose();
    this.renderer.domElement.remove();
    this.labels.domElement.remove();
  }

  private loop = (): void => {
    this.frame = requestAnimationFrame(this.loop);
    const dt = Math.min(this.clock.getDelta(), 0.1);
    // With reduced motion, animation time stands still: orbits, pulses and star surfaces freeze where they are.
    if (!reducedMotion()) this.animTime += dt;
    if (!this.view) return;
    this.view.update(dt, this.animTime);
    this.renderer.render(this.view.scene, this.view.camera);
    this.labels.render(this.view.scene, this.view.camera);
  };

  private resize(): void {
    const { clientWidth: w, clientHeight: h } = this.container;
    if (w === 0 || h === 0) return;
    this.renderer.setSize(w, h);
    this.labels.setSize(w, h);
    if (this.view) {
      this.view.camera.aspect = w / h;
      this.view.camera.updateProjectionMatrix();
    }
  }

  private pickAt(event: PointerEvent | MouseEvent): PickResult {
    if (!this.view) return null;
    const rect = this.renderer.domElement.getBoundingClientRect();
    this.pointer.set(
      ((event.clientX - rect.left) / rect.width) * 2 - 1,
      -((event.clientY - rect.top) / rect.height) * 2 + 1,
    );
    this.raycaster.setFromCamera(this.pointer, this.view.camera);
    return this.view.pick(this.raycaster);
  }

  private onPointerMove = (e: PointerEvent): void => {
    const result = this.pickAt(e);
    this.renderer.domElement.style.cursor = result ? "pointer" : "";
    this.callbacks.onHover(result);
  };

  private onPointerLeave = (): void => this.callbacks.onHover(null);

  private onPointerDown = (e: PointerEvent): void => {
    this.downAt = { x: e.clientX, y: e.clientY };
  };

  /** A click is a press and release without dragging, so rotating the view never selects. */
  private onPointerUp = (e: PointerEvent): void => {
    if (!this.downAt || e.button !== 0) return;
    const moved = Math.hypot(e.clientX - this.downAt.x, e.clientY - this.downAt.y);
    this.downAt = null;
    if (moved >= 5) return;
    const result = this.pickAt(e);
    this.lastClick = { result, at: performance.now() };
    this.callbacks.onClick(result);
  };

  private onDoubleClick = (e: MouseEvent): void => {
    const recent = this.lastClick && performance.now() - this.lastClick.at < 600 ? this.lastClick.result : null;
    this.callbacks.onDoubleClick(recent ?? this.pickAt(e));
  };
}
