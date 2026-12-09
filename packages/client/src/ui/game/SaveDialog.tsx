import { CONTENT } from "@game/content";
import type { GameState } from "@game/sim";
import { useRef, useState } from "react";
import {
  AUTOSAVE,
  type SaveMeta,
  deleteSave,
  describeGame,
  exportSave,
  importSave,
  listSaves,
  readSave,
  writeSave,
} from "../../game/saves";
import type { GameConfig } from "../../game/setup";
import { fmtCycle } from "../../game/calendar";

interface Props {
  /** The game in progress, if there is one: it can be saved. */
  current: { state: GameState; config: GameConfig } | null;
  onLoad(state: GameState, config: GameConfig): void;
  onClose(): void;
}

const when = (iso: string) => new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });

/** Save the game in progress, and load, delete, export or import saved games. */
export function SaveDialog({ current, onLoad, onClose }: Props) {
  const [saves, setSaves] = useState(listSaves);
  const [name, setName] = useState(current ? describeGame(current.state) : "");
  const [message, setMessage] = useState<{ text: string; bad?: boolean } | null>(null);
  const file = useRef<HTMLInputElement>(null);

  const attempt = (f: () => void) => {
    try {
      f();
    } catch (e) {
      setMessage({ text: `Couldn't do that: ${(e as Error).message}.`, bad: true });
    }
  };
  const load = (state: GameState, meta: SaveMeta) => onLoad(state, meta.config);

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal panel" role="dialog" aria-modal="true" aria-label="Saved games" onClick={(e) => e.stopPropagation()}>
        <button className="close" onClick={onClose} aria-label="Close">
          ×
        </button>
        <h3>Saved games</h3>
        {current && (
          <form
            className="save-row"
            onSubmit={(e) => {
              e.preventDefault();
              attempt(() => {
                writeSave(current.state, current.config, name.trim() || describeGame(current.state));
                setSaves(listSaves());
                setMessage({ text: "Saved." });
              });
            }}
          >
            <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Name this save" />
            <button type="submit" className="primary">
              Save
            </button>
            <button type="button" onClick={() => exportSave(current.state, current.config)} title="Download as a file">
              Export…
            </button>
          </form>
        )}
        {message && <p className={`small ${message.bad ? "bad-text" : "muted"}`}>{message.text}</p>}
        {saves.length === 0 ? (
          <p className="muted small">No saved games in this browser yet.</p>
        ) : (
          <ul className="save-list">
            {saves.map((s) => (
              <li key={s.id}>
                <div>
                  <strong>{s.id === AUTOSAVE ? "Autosave" : s.name}</strong>
                  <div className="muted tiny">
                    {CONTENT.species[s.species]?.name ?? "?"} · {fmtCycle(s.turn)} · {s.config.size} cluster · {when(s.savedAt)}
                  </div>
                </div>
                <button className="primary" onClick={() => attempt(() => {
                  const { state, meta } = readSave(s.id);
                  load(state, meta);
                })}>
                  Load
                </button>
                <button
                  onClick={() => {
                    deleteSave(s.id);
                    setSaves(listSaves());
                  }}
                  title="Delete this save"
                >
                  Delete
                </button>
              </li>
            ))}
          </ul>
        )}
        <p className="small">
          <button className="link inline" onClick={() => file.current?.click()}>
            Import a saved game from a file…
          </button>
          <input
            ref={file}
            type="file"
            accept="application/json,.json"
            hidden
            onChange={async (e) => {
              const f = e.target.files?.[0];
              e.target.value = "";
              if (!f) return;
              try {
                const { state, meta } = await importSave(f);
                load(state, meta);
              } catch (err) {
                setMessage({ text: `Couldn't load that file: ${(err as Error).message}.`, bad: true });
              }
            }}
          />
        </p>
      </div>
    </div>
  );
}
