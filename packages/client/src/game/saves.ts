import { CONTENT } from "@game/content";
import { type GameState, deserializeGame, serializeGame } from "@game/sim";
import type { GameConfig } from "./setup";
import { PLAYER_ID } from "./player";
import { fmtCycle } from "./calendar";

/**
 * The cluster seen from above, as the player knew it, for the save menu's
 * picture. Stars are [x, y, owner] with x and y from 0 to 100, and owner an
 * empire's index, NONE when nobody known lives there, or UNSEEN when the
 * player hasn't explored it. Lanes join two star indices.
 */
export interface SavePreview {
  stars: [number, number, number][];
  lanes: [number, number][];
  home: number;
}

export const NONE = -1;
export const UNSEEN = -2;

/** A few figures about the player's empire, for the save menu. */
export interface SaveStats {
  colonies: number;
  population: number;
  techs: number;
  ships: number;
  explored: number;
  systems: number;
  /** Other empires still in the game. */
  rivals: number;
  over: boolean;
}

/** What's kept with a saved game besides its state, and listed in the save menu. */
export interface SaveMeta {
  name: string;
  /** ISO time. */
  savedAt: string;
  turn: number;
  species: string;
  config: GameConfig;
  /** Missing from saves made before they were added. */
  preview?: SavePreview;
  stats?: SaveStats;
}

export type SaveEntry = SaveMeta & { id: string };

export const AUTOSAVE = "autosave";
const INDEX_KEY = "u4x.saves";
const slotKey = (id: string) => `u4x.save.${id}`;

export function listSaves(): SaveEntry[] {
  try {
    const index = JSON.parse(localStorage.getItem(INDEX_KEY) ?? "[]") as SaveEntry[];
    // The autosave first, then the newest.
    return index.sort((a, b) => Number(b.id === AUTOSAVE) - Number(a.id === AUTOSAVE) || (a.savedAt < b.savedAt ? 1 : -1));
  } catch {
    return [];
  }
}

function writeIndex(index: SaveEntry[]): void {
  localStorage.setItem(INDEX_KEY, JSON.stringify(index));
}

export function describeGame(state: GameState): string {
  const me = state.empires.find((e) => e.id === PLAYER_ID);
  const species = me ? CONTENT.species[me.species]?.name ?? me.species : "?";
  return `${species} · ${fmtCycle(state.turn)}`;
}

export function previewOf(state: GameState): SavePreview {
  const me = state.empires.find((e) => e.id === PLAYER_ID);
  const seen = new Set(me?.explored ?? []);
  const systems = state.galaxy.systems;
  const xs = systems.map((s) => s.position.x);
  const zs = systems.map((s) => s.position.z);
  const [x0, x1, z0, z1] = [Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs)];
  const span = Math.max(x1 - x0, z1 - z0, 1);
  const scale = (v: number, lo: number, hi: number) => Math.round(50 + ((v - (lo + hi) / 2) / span) * 100);

  // Who lives in each explored system: the player first, then the first other settler.
  const owner = new Map<number, number>();
  for (const c of state.colonies) {
    const systemId = state.galaxy.planets[c.planetId]!.systemId;
    if (c.empireId !== PLAYER_ID && !seen.has(systemId)) continue;
    const index = state.empires.findIndex((e) => e.id === c.empireId);
    if (!owner.has(systemId) || c.empireId === PLAYER_ID) owner.set(systemId, index);
  }
  return {
    stars: systems.map((s) => [
      scale(s.position.x, x0, x1),
      scale(s.position.z, z0, z1),
      seen.has(s.id) ? owner.get(s.id) ?? NONE : UNSEEN,
    ]),
    lanes: state.galaxy.lanes.filter((l) => seen.has(l.a) || seen.has(l.b)).map((l) => [l.a, l.b]),
    home: me?.homeSystemId ?? 0,
  };
}

export function statsOf(state: GameState): SaveStats {
  const me = state.empires.find((e) => e.id === PLAYER_ID);
  const mine = state.colonies.filter((c) => c.empireId === PLAYER_ID);
  return {
    colonies: mine.length,
    population: mine.reduce((n, c) => n + c.population, 0),
    techs: me?.research.known.length ?? 0,
    ships: state.fleets.filter((f) => f.empireId === PLAYER_ID).reduce((n, f) => n + f.ships.length, 0),
    explored: me?.explored.length ?? 0,
    systems: state.galaxy.systems.length,
    rivals: state.empires.filter((e) => e.id !== PLAYER_ID && !e.eliminated).length,
    over: state.victory !== null || !!me?.eliminated,
  };
}

function metaFor(state: GameState, config: GameConfig, name: string): SaveMeta {
  const me = state.empires.find((e) => e.id === PLAYER_ID);
  return {
    name,
    savedAt: new Date().toISOString(),
    turn: state.turn,
    species: me?.species ?? "",
    config,
    preview: previewOf(state),
    stats: statsOf(state),
  };
}

/**
 * Save into a slot (a new one unless `id` is given). Throws with a readable
 * message if the browser's storage is full.
 */
export function writeSave(state: GameState, config: GameConfig, name: string, id = `s${Date.now().toString(36)}`): string {
  const meta = metaFor(state, config, name);
  try {
    localStorage.setItem(slotKey(id), serializeGame(state, meta));
  } catch {
    throw new Error("the browser's storage is full: delete an old save, or export this one to a file");
  }
  writeIndex([...listSaves().filter((s) => s.id !== id), { ...meta, id }]);
  return id;
}

export function readSave(id: string): { state: GameState; meta: SaveMeta } {
  const text = localStorage.getItem(slotKey(id));
  if (!text) throw new Error("that save is gone");
  return deserializeGame<SaveMeta>(text);
}

/** Saves made before pictures and figures were kept them get them now, read from the saved game. */
export function fillInSaves(): void {
  const index = listSaves();
  let changed = false;
  for (const entry of index) {
    if (entry.preview && entry.stats) continue;
    try {
      const { state } = readSave(entry.id);
      entry.preview = previewOf(state);
      entry.stats = statsOf(state);
      changed = true;
    } catch {
      // Damaged or from another version: it stays as it was, and says so when loaded.
    }
  }
  try {
    if (changed) writeIndex(index);
  } catch {
    // Storage full: the pictures can wait.
  }
}

export function deleteSave(id: string): void {
  localStorage.removeItem(slotKey(id));
  writeIndex(listSaves().filter((s) => s.id !== id));
}

function download(text: string, fileName: string): void {
  const blob = new Blob([text], { type: "application/json" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = fileName;
  a.click();
  URL.revokeObjectURL(a.href);
}

const fileNameFor = (seed: string, turn: number) => `lanefall-${seed}-cycle-${turn}.json`;

/** Download a game as a .json file. */
export function exportSave(state: GameState, config: GameConfig, name = describeGame(state)): void {
  download(serializeGame(state, metaFor(state, config, name)), fileNameFor(config.seed, state.turn));
}

/** Download a game saved in this browser as a .json file, without loading it. */
export function exportSlot(id: string): void {
  const text = localStorage.getItem(slotKey(id));
  const meta = listSaves().find((s) => s.id === id);
  if (!text || !meta) throw new Error("that save is gone");
  download(text, fileNameFor(meta.config.seed, meta.turn));
}

/** Roughly how much of the browser's storage the saved games take, in bytes. */
export function storageUsed(): number {
  let chars = 0;
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i)!;
    if (key.startsWith("u4x.save")) chars += key.length + (localStorage.getItem(key)?.length ?? 0);
  }
  return chars * 2;
}

/** "just now", "5 minutes ago", "yesterday", or a date for anything older than a week. */
export function savedAgo(iso: string, now = Date.now()): string {
  const then = new Date(iso);
  const minutes = Math.floor((now - then.getTime()) / 60_000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} minute${minutes === 1 ? "" : "s"} ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} hour${hours === 1 ? "" : "s"} ago`;
  const days = Math.floor(hours / 24);
  if (days === 1) return "yesterday";
  if (days < 7) return `${days} days ago`;
  return then.toLocaleDateString(undefined, { dateStyle: "medium" });
}

/** Read a game from a file the player picked. */
export async function importSave(file: File): Promise<{ state: GameState; meta: SaveMeta }> {
  return deserializeGame<SaveMeta>(await file.text());
}
