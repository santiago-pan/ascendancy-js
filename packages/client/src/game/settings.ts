import { useSyncExternalStore } from "react";

/** The player's preferences, kept in the browser between games. */
export interface Settings {
  /** 0–1 overall loudness. */
  volume: number;
  music: boolean;
  sfx: boolean;
  /** "auto" follows the system's reduce-motion setting. */
  motion: "auto" | "full" | "reduced";
  /** Empire colours: the standard set, or one chosen to stay distinct with colour-blindness. */
  palette: "standard" | "colorblind";
  /** The colony surface as a turning globe, or as a flat map. */
  colonyView: "globe" | "flat";
  /** Show the coach's tips in new games. */
  tutorial: boolean;
  /** Tutorial steps already done or dismissed. */
  tutorialSeen: string[];
}

const KEY = "u4x.settings";

export const DEFAULT_SETTINGS: Settings = {
  volume: 0.6,
  music: true,
  sfx: true,
  motion: "auto",
  palette: "standard",
  colonyView: "globe",
  tutorial: true,
  tutorialSeen: [],
};

function load(): Settings {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? "{}") as Partial<Settings>;
    return { ...DEFAULT_SETTINGS, ...raw, tutorialSeen: Array.isArray(raw.tutorialSeen) ? raw.tutorialSeen : [] };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

let current: Settings = typeof localStorage === "undefined" ? { ...DEFAULT_SETTINGS } : load();
const listeners = new Set<() => void>();

export function getSettings(): Settings {
  return current;
}

export function updateSettings(change: Partial<Settings>): void {
  current = { ...current, ...change };
  try {
    localStorage.setItem(KEY, JSON.stringify(current));
  } catch {
    // Settings still apply for this visit.
  }
  for (const l of listeners) l();
}

export function subscribeSettings(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useSettings(): Settings {
  return useSyncExternalStore(subscribeSettings, getSettings, getSettings);
}

const systemReduced = () =>
  typeof matchMedia !== "undefined" && matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Whether animation should be kept to a minimum. */
export function reducedMotion(settings: Settings = current): boolean {
  return settings.motion === "reduced" || (settings.motion === "auto" && systemReduced());
}
