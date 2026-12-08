import { checksum } from "./hash";
import { type GameState, STATE_VERSION } from "./state";

export const SAVE_FORMAT = "lanefall-save";
/** What save files were called before the game had its name; they still load. */
const OLD_SAVE_FORMATS: readonly string[] = ["untitled-4x-save"];

/** A saved game: the state, a checksum to catch damage, and anything the client wants kept with it. */
export interface SaveFile<Meta = unknown> {
  format: typeof SAVE_FORMAT;
  version: number;
  checksum: string;
  meta: Meta;
  state: GameState;
}

export function serializeGame<Meta>(state: GameState, meta: Meta): string {
  const file: SaveFile<Meta> = { format: SAVE_FORMAT, version: STATE_VERSION, checksum: checksum(state), meta, state };
  return JSON.stringify(file);
}

/** Read a save back. Throws with a reason a player can understand when it can't be loaded. */
export function deserializeGame<Meta = unknown>(text: string): { state: GameState; meta: Meta } {
  let file: Partial<SaveFile<Meta>>;
  try {
    file = JSON.parse(text);
  } catch {
    throw new Error("this isn't a saved game (not valid JSON)");
  }
  if (!file || typeof file !== "object" || (file.format !== SAVE_FORMAT && !OLD_SAVE_FORMATS.includes(file.format ?? ""))) throw new Error("this isn't a saved game");
  if (file.version !== STATE_VERSION || file.state?.version !== STATE_VERSION) {
    throw new Error(`this save is from a different version of the game (save format ${file.version}, game ${STATE_VERSION})`);
  }
  const state = file.state;
  if (!Array.isArray(state.empires) || !Array.isArray(state.colonies) || !Array.isArray(state.fleets) || !state.galaxy) {
    throw new Error("this save is incomplete");
  }
  if (checksum(state) !== file.checksum) throw new Error("this save is damaged (its checksum doesn't match)");
  return { state, meta: file.meta as Meta };
}
