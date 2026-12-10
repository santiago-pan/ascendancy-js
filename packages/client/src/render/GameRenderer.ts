import * as THREE from "three";
import { CSS2DRenderer } from "three/addons/renderers/CSS2DRenderer.js";
import type { PickResult, View } from "./view";
import { reducedMotion } from "../game/settings";

/** Drawing resolution, at most this many pixels per CSS pixel: past 1.5 the difference is hard to see and costly to draw. */
export const MAX_PIXEL_RATIO = 1.5;

/**
 * For a render loop on requestAnimationFrame: whether enough time has passed since `last` to draw at
 * `fps`. A little slack, so a 120 Hz screen draws every other frame at 60 rather than every third.
 */
export function frameDue(now: number, last: number, fps: number): boolean {
  return now - last >= 1000 / fps - 3;
}

/** Frames a second while the player is doing something or the view is busy. */
const ACTIVE_FPS = 60;
/** How long after the last input the renderer stays at its active rate. */
const ACTIVE_AFTER_INPUT_MS = 2500;

/** Decides which animation frames to draw: the active rate for a while after input, or while busy; the idle rate otherwise. */
export class FramePacer {
  private lastDraw = -Infinity;
  private lastInput = -Infinity;

  constructor(private readonly idleFps = 30) {}

  /** The player did something: draw at the active rate for a while. */
  poke = (): void => {
    this.lastInput = performance.now();
  };

  /** Whether to draw this animation frame. */
  due(busy = false): boolean {
    const now = performance.now();
    const active = busy || now - this.lastInput < ACTIVE_AFTER_INPUT_MS;
    if (!frameDue(now, this.lastDraw, active ? ACTIVE_FPS : this.idleFps)) return false;
    this.lastDraw = now;
    return true;
  }
}

export interface RendererOptions {
  /** Frames a second when nothing is going on: idle animation (orbits, pulses, a slowly turning map) looks fine slower. */
  idleFps?: number;
}

export interface RendererCallbacks {
  onHover(result: PickResult): void;
  onClick(result: PickResult): void;
  onDoubleClick(result: PickResult): void;
  /** The player grabbed the view: pressed on it or scrolled it. */
  onInteract?(): void;
}

/**
 * Owns the WebGL canvas, the label layer, input picking and the frame loop. Shows one View at a time.
 * It draws at most ACTIVE_FPS, drops to the idle rate when nothing is happening, and stops while paused,
 * so a turn-based game doesn't redraw a still screen 120 times a second.
 */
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
  private paused = false;
  private readonly pacer: FramePacer;
  /** The camera the labels were last placed for. */
  private readonly labelCamera = new THREE.Matrix4();
  /** The labels need placing whatever the camera did: a new view, or a resize. */
  private labelsStale = true;
  private downAt: { x: number; y: number } | null = null;
  /** What the last click hit. A double-click reuses it, since a click can start a camera move. */
  private lastClick: { result: PickResult; at: number } | null = null;

  constructor(
    private readonly container: HTMLElement,
    private readonly callbacks: RendererCallbacks,
    options: RendererOptions = {},
  ) {
    this.pacer = new FramePacer(options.idleFps ?? 30);
    this.renderer = new THREE.WebGLRenderer({ antialias: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, MAX_PIXEL_RATIO));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    container.appendChild(this.renderer.domElement);

    // Label stacking order barely matters and re-sorting rewrites every label's z-index each frame.
    (this.labels as CSS2DRenderer & { sortObjects: boolean }).sortObjects = false;
    const labelDom = this.labels.domElement;
    labelDom.className = "label-layer";
    container.appendChild(labelDom);

    const canvas = this.renderer.domElement;
    canvas.addEventListener("pointermove", this.onPointerMove);
    canvas.addEventListener("pointerdown", this.onPointerDown);
    canvas.addEventListener("pointerup", this.onPointerUp);
    canvas.addEventListener("dblclick", this.onDoubleClick);
    canvas.addEventListener("pointerleave", this.onPointerLeave);
    canvas.addEventListener("wheel", this.onWheel, { passive: true });
    window.addEventListener("keydown", this.onInput);

    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(container);
    this.resize();
    this.loop();
  }

  /**
   * Stop drawing while something opaque covers the canvas (the research, designer or colony screen).
   * The last frame stays on screen.
   */
  setPaused(paused: boolean): void {
    if (paused === this.paused) return;
    this.paused = paused;
    if (paused) cancelAnimationFrame(this.frame);
    else {
      this.clock.getDelta(); // don't count the pause as animation time
      this.pacer.poke();
      this.loop();
    }
  }

  setView(view: View | null): void {
    if (view === this.view) return;
    this.labelsStale = true;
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
    window.removeEventListener("keydown", this.onInput);
    this.view?.deactivate();
    this.renderer.dispose();
    this.renderer.domElement.remove();
    this.labels.domElement.remove();
  }

  private loop = (): void => {
    this.frame = requestAnimationFrame(this.loop);
    if (!this.pacer.due(this.view?.busy?.() ?? false)) return;
    const dt = Math.min(this.clock.getDelta(), 0.1);
    // With reduced motion, animation time stands still: orbits, pulses and star surfaces freeze where they are.
    if (!reducedMotion()) this.animTime += dt;
    if (!this.view) return;
    this.view.update(dt, this.animTime);
    this.renderer.render(this.view.scene, this.view.camera);
    this.placeLabels(this.view);
  };

  /** Re-place the DOM labels, unless they're pinned to things that don't move and the camera hasn't either. */
  private placeLabels(view: View): void {
    const camera = view.camera;
    if (view.labelsFollowCamera && !this.labelsStale && nearlyEqual(this.labelCamera, camera.matrixWorld)) return;
    this.labels.render(view.scene, camera);
    this.labelCamera.copy(camera.matrixWorld);
    this.labelsStale = false;
  }

  private onInput = (): void => {
    this.pacer.poke();
  };

  private onWheel = (): void => {
    this.pacer.poke();
    this.callbacks.onInteract?.();
  };

  private resize(): void {
    const { clientWidth: w, clientHeight: h } = this.container;
    if (w === 0 || h === 0) return;
    this.renderer.setSize(w, h);
    this.labels.setSize(w, h);
    this.labelsStale = true;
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
    this.pacer.poke();
    const result = this.pickAt(e);
    this.renderer.domElement.style.cursor = result ? "pointer" : "";
    this.callbacks.onHover(result);
  };

  private onPointerLeave = (): void => this.callbacks.onHover(null);

  private onPointerDown = (e: PointerEvent): void => {
    this.pacer.poke();
    this.callbacks.onInteract?.();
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

/**
 * Whether two camera matrices are the same to well under a pixel. Camera damping eases out forever,
 * so a camera that has stopped still creeps by a few millionths every frame.
 */
function nearlyEqual(a: THREE.Matrix4, b: THREE.Matrix4): boolean {
  for (let i = 0; i < 16; i++) if (Math.abs(a.elements[i]! - b.elements[i]!) > 1e-5) return false;
  return true;
}
