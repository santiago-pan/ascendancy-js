import { CONTENT } from "@game/content";
import { type GameState, deserializeGame, serializeGame } from "@game/sim";
import type { GameConfig } from "./setup";
import { PLAYER_ID } from "./player";
import { fmtCycle } from "./calendar";

/** What's kept with a saved game besides its state, and listed in the save menu. */
export interface SaveMeta {
  name: string;
  /** ISO time. */
  savedAt: string;
  turn: number;
  species: string;
  config: GameConfig;
}

export const AUTOSAVE = "autosave";
const INDEX_KEY = "u4x.saves";
const slotKey = (id: string) => `u4x.save.${id}`;

export function listSaves(): (SaveMeta & { id: string })[] {
  try {
    const index = JSON.parse(localStorage.getItem(INDEX_KEY) ?? "[]") as (SaveMeta & { id: string })[];
    return index.sort((a, b) => (a.savedAt < b.savedAt ? 1 : -1));
  } catch {
    return [];
  }
}

function writeIndex(index: (SaveMeta & { id: string })[]): void {
  localStorage.setItem(INDEX_KEY, JSON.stringify(index));
}

export function describeGame(state: GameState): string {
  const me = state.empires.find((e) => e.id === PLAYER_ID);
  const species = me ? CONTENT.species[me.species]?.name ?? me.species : "?";
  return `${species} · ${fmtCycle(state.turn)}`;
}

function metaFor(state: GameState, config: GameConfig, name: string): SaveMeta {
  const me = state.empires.find((e) => e.id === PLAYER_ID);
  return { name, savedAt: new Date().toISOString(), turn: state.turn, species: me?.species ?? "", config };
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

export function deleteSave(id: string): void {
  localStorage.removeItem(slotKey(id));
  writeIndex(listSaves().filter((s) => s.id !== id));
}

/** Download a game as a .json file. */
export function exportSave(state: GameState, config: GameConfig): void {
  const meta = metaFor(state, config, describeGame(state));
  const blob = new Blob([serializeGame(state, meta)], { type: "application/json" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `lanefall-${config.seed}-cycle-${state.turn}.json`;
  a.click();
  URL.revokeObjectURL(a.href);
}

/** Read a game from a file the player picked. */
export async function importSave(file: File): Promise<{ state: GameState; meta: SaveMeta }> {
  return deserializeGame<SaveMeta>(await file.text());
}
