import type * as THREE from "three";

export type PickResult =
  | { kind: "system"; id: number }
  | { kind: "planet"; id: number }
  | { kind: "fleet"; id: number }
  | { kind: "combatant"; key: string }
  | null;

/** One 3D screen (the cluster map, a system). GameRenderer shows one at a time. */
export interface View {
  readonly scene: THREE.Scene;
  readonly camera: THREE.PerspectiveCamera;
  /** Called when the view becomes visible / hidden. */
  activate(dom: HTMLElement): void;
  deactivate(): void;
  update(dt: number, time: number): void;
  /** Something is under way that should play smoothly (a camera flight, ships moving), beyond idle animation. */
  busy?(): boolean;
  /** Its labels are pinned to things that never move, so they only need re-placing when the camera moves. */
  readonly labelsFollowCamera?: boolean;
  pick(raycaster: THREE.Raycaster): PickResult;
  dispose(): void;
}

/** Dispose every geometry/material under a scene and remove its DOM labels. */
export function disposeScene(scene: THREE.Object3D): void {
  scene.traverse((obj) => {
    const o = obj as Partial<THREE.Mesh>;
    o.geometry?.dispose();
    const m = o.material;
    if (Array.isArray(m)) m.forEach((x) => x.dispose());
    else m?.dispose();
  });
  // Label elements live in the DOM, outside WebGL: take them out explicitly.
  scene.traverse((obj) => {
    const el = (obj as { element?: unknown }).element;
    if (el instanceof HTMLElement) el.remove();
  });
  for (const child of [...scene.children]) child.removeFromParent();
}

export function easeInOut(t: number): number {
  return t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2;
}
