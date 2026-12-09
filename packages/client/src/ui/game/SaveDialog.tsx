import { CONTENT } from "@game/content";
import type { GameState } from "@game/sim";
import { type ReactNode, useMemo, useRef, useState } from "react";
import { fmtCycle } from "../../game/calendar";
import {
  AUTOSAVE,
  type SaveEntry,
  type SavePreview as Preview,
  type SaveStats,
  deleteSave,
  describeGame,
  exportSave,
  exportSlot,
  fillInSaves,
  importSave,
  listSaves,
  previewOf,
  readSave,
  savedAgo,
  statsOf,
  storageUsed,
  writeSave,
} from "../../game/saves";
import { PLAYER_ID } from "../../game/player";
import type { GameConfig } from "../../game/setup";
import { capitalize } from "../../render/palette";
import { Modal } from "../Modal";
import { Glyph } from "../tech/TechIcon";
import { SpeciesEmblem } from "../title/SpeciesEmblem";
import { SavePreview } from "./SavePreview";

type Tab = "save" | "load";

interface Props {
  /** The game in progress, if there is one: it can be saved. */
  current: { state: GameState; config: GameConfig } | null;
  onLoad(state: GameState, config: GameConfig): void;
  onClose(): void;
}

/** A new save, in the save tab's list. */
const NEW = "";
/** Most browsers give a site about this much storage. */
const QUOTA = 5 * 1024 * 1024;

type Confirm = { kind: "replace" | "delete" | "load"; id: string } | null;
type Note = { text: string; bad?: boolean } | null;

const savedAt = (iso: string) => new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
const megabytes = (bytes: number) => (bytes < 100 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`);
const title = (s: SaveEntry) => (s.id === AUTOSAVE ? "Autosave" : s.name);

/** Save the game in progress, and load, delete, export or import saved games. */
export function SaveDialog({ current, onLoad, onClose }: Props) {
  const [saves, setSaves] = useState(() => {
    fillInSaves();
    return listSaves();
  });
  const [tab, setTab] = useState<Tab>(current ? "save" : "load");
  const [selected, setSelected] = useState<string>(() => (current ? NEW : saves[0]?.id ?? NEW));
  const [name, setName] = useState(current ? describeGame(current.state) : "");
  const [confirm, setConfirm] = useState<Confirm>(null);
  const [note, setNote] = useState<Note>(null);
  const [dragging, setDragging] = useState(false);
  const [used, setUsed] = useState(storageUsed);
  const file = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);

  const live = useMemo(() => (current ? { preview: previewOf(current.state), stats: statsOf(current.state) } : null), [current]);
  const slots = tab === "save" ? saves.filter((s) => s.id !== AUTOSAVE) : saves;
  const chosen = saves.find((s) => s.id === selected) ?? null;
  // The one list entry Tab reaches; arrow keys move between the rest.
  const focusable = slots.some((s) => s.id === selected) ? selected : tab === "save" ? NEW : slots[0]?.id;

  const refresh = () => {
    setSaves(listSaves());
    setUsed(storageUsed());
  };
  const attempt = (f: () => void) => {
    try {
      f();
    } catch (e) {
      setNote({ text: `Couldn't do that: ${(e as Error).message}.`, bad: true });
    }
  };
  const pick = (id: string) => {
    setSelected(id);
    setConfirm(null);
    setNote(null);
    if (tab === "save" && current) setName(id === NEW ? describeGame(current.state) : saves.find((s) => s.id === id)?.name ?? "");
  };
  const switchTab = (t: Tab) => {
    if (t === tab) return;
    setTab(t);
    setConfirm(null);
    setNote(null);
    if (t === "save" && current) {
      setSelected(NEW);
      setName(describeGame(current.state));
    } else {
      setSelected(saves[0]?.id ?? NEW);
    }
  };

  const save = (id?: string) => {
    if (!current) return;
    attempt(() => {
      const label = name.trim() || describeGame(current.state);
      const slot = writeSave(current.state, current.config, label, id);
      refresh();
      setSelected(slot);
      setConfirm(null);
      setNote({ text: id ? `Replaced “${label}” with this game.` : `Saved as “${label}”.` });
    });
  };
  const load = (id: string) =>
    attempt(() => {
      const { state, meta } = readSave(id);
      onLoad(state, meta.config);
    });
  const remove = (id: string) => {
    const gone = saves.find((s) => s.id === id);
    deleteSave(id);
    const left = listSaves();
    refresh();
    setConfirm(null);
    setSelected(tab === "save" ? NEW : left[0]?.id ?? NEW);
    setNote({ text: `Deleted “${gone ? title(gone) : "that save"}”.` });
  };
  const importFile = async (f: File) => {
    try {
      const { state, meta } = await importSave(f);
      const config = (meta as { config?: GameConfig } | undefined)?.config;
      if (!config) throw new Error("this file doesn't say how its game was set up");
      const label = (meta as { name?: string }).name?.trim() || describeGame(state);
      const id = writeSave(state, config, label);
      refresh();
      setTab("load");
      setSelected(id);
      setConfirm(null);
      setNote({ text: `Added “${label}” from ${f.name}.` });
    } catch (err) {
      setNote({ text: `Couldn't read ${f.name}: ${(err as Error).message}.`, bad: true });
    }
  };

  // Up and down move through the list; Enter and double-click do the tab's main action.
  const onListKey = (e: React.KeyboardEvent) => {
    const ids = [...(tab === "save" ? [NEW] : []), ...slots.map((s) => s.id)];
    const at = ids.indexOf(selected);
    const step = e.key === "ArrowDown" ? 1 : e.key === "ArrowUp" ? -1 : 0;
    if (step === 0 || ids.length === 0) return;
    e.preventDefault();
    const next = ids[Math.max(0, Math.min(ids.length - 1, at + step))]!;
    pick(next);
    list.current?.querySelector<HTMLElement>(`[data-slot="${next}"]`)?.focus();
  };
  const activate = (id: string) => {
    if (tab === "load" && id !== NEW) {
      if (current) setConfirm({ kind: "load", id });
      else load(id);
    }
  };

  return (
    <Modal title={current ? "Saved games" : "Load a game"} onClose={onClose} className="saves">
      <div
        className={`saves-body${dragging ? " dragging" : ""}`}
        onDragOver={(e) => {
          if (![...e.dataTransfer.types].includes("Files")) return;
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragging(false);
        }}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          const f = e.dataTransfer.files[0];
          if (f) void importFile(f);
        }}
      >
        {current && (
          <div className="save-tabs" role="tablist" aria-label="Save or load">
            {(["save", "load"] as const).map((t) => (
              <button key={t} role="tab" aria-selected={tab === t} className={tab === t ? "active" : ""} onClick={() => switchTab(t)}>
                <Glyph name={t === "save" ? "crates" : "scroll"} size={16} />
                {t === "save" ? "Save this game" : "Load a game"}
              </button>
            ))}
          </div>
        )}

        <div className="saves-main">
          <div className="save-slots" role="listbox" aria-label={tab === "save" ? "Where to save" : "Saved games"} ref={list} onKeyDown={onListKey}>
            {tab === "save" && (
              <button
                role="option"
                aria-selected={selected === NEW}
                data-slot={NEW}
                tabIndex={focusable === NEW ? 0 : -1}
                className={`save-slot new${selected === NEW ? " selected" : ""}`}
                onClick={() => pick(NEW)}
              >
                <span className="slot-plus" aria-hidden="true">+</span>
                <span className="slot-text">
                  <strong>New save</strong>
                  <span className="muted tiny">Keep every save you have</span>
                </span>
              </button>
            )}
            {slots.map((s) => (
              <button
                key={s.id}
                role="option"
                aria-selected={selected === s.id}
                data-slot={s.id}
                tabIndex={focusable === s.id ? 0 : -1}
                className={`save-slot${selected === s.id ? " selected" : ""}`}
                onClick={() => pick(s.id)}
                onDoubleClick={() => activate(s.id)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && tab === "load") {
                    e.preventDefault();
                    activate(s.id);
                  }
                }}
              >
                <span className="slot-thumb">
                  {s.preview ? <SavePreview preview={s.preview} size={44} /> : <SpeciesEmblem id={s.species || null} size={36} />}
                </span>
                <span className="slot-text">
                  <strong>
                    {title(s)}
                    {s.id === AUTOSAVE && <span className="slot-tag">auto</span>}
                  </strong>
                  <span className="muted tiny">
                    {fmtCycle(s.turn)} · {savedAgo(s.savedAt)}
                  </span>
                </span>
              </button>
            ))}
            {slots.length === 0 && tab === "load" && (
              <div className="saves-empty">
                <Glyph name="scroll" size={30} />
                <strong>No saved games yet</strong>
                <span className="muted small">Saves made in this browser appear here. You can also add one from a file.</span>
              </div>
            )}
          </div>

          <section className="save-detail" aria-live="polite">
            {tab === "save" && current && live ? (
              <SaveForm
                preview={live.preview}
                stats={live.stats}
                species={current.state.empires.find((e) => e.id === PLAYER_ID)?.species ?? null}
                turn={current.state.turn}
                config={current.config}
                name={name}
                setName={setName}
                replacing={chosen}
                confirming={confirm?.kind === "replace"}
                onSave={() => (chosen ? setConfirm({ kind: "replace", id: chosen.id }) : save())}
                onConfirm={() => chosen && save(chosen.id)}
                onCancel={() => setConfirm(null)}
                onExport={() => attempt(() => exportSave(current.state, current.config, name.trim() || describeGame(current.state)))}
              />
            ) : chosen ? (
              <>
                <Summary
                  preview={chosen.preview}
                  stats={chosen.stats}
                  species={chosen.species || null}
                  turn={chosen.turn}
                  config={chosen.config}
                  heading={<h4 className="save-name">{title(chosen)}</h4>}
                  when={chosen.savedAt}
                />
                {confirm?.kind === "delete" ? (
                  <Ask
                    text={`Delete “${title(chosen)}”? This can't be undone.`}
                    yes="Delete it"
                    no="Keep it"
                    danger
                    onYes={() => remove(chosen.id)}
                    onNo={() => setConfirm(null)}
                  />
                ) : confirm?.kind === "load" ? (
                  <Ask
                    text="Loading ends the game in progress. Anything since you last saved it will be lost."
                    yes="Load anyway"
                    no="Save mine first"
                    onYes={() => load(chosen.id)}
                    onNo={() => switchTab("save")}
                  />
                ) : (
                  <div className="save-actions">
                    <button className="primary" onClick={() => activate(chosen.id)}>
                      Load
                    </button>
                    <button onClick={() => attempt(() => exportSlot(chosen.id))} title="Download this save as a file">
                      Export
                    </button>
                    <button className="danger" onClick={() => setConfirm({ kind: "delete", id: chosen.id })}>
                      Delete
                    </button>
                  </div>
                )}
              </>
            ) : (
              <p className="muted small saves-hint">Choose a saved game to see it here.</p>
            )}
            {note && <p className={`save-note small ${note.bad ? "bad-text" : ""}`}>{note.text}</p>}
          </section>
        </div>

        <footer className="saves-foot">
          <button onClick={() => file.current?.click()}>Add a save from a file…</button>
          <span className="muted tiny drop-hint">or drop a .json file here</span>
          <span className="storage" title="Saved games are kept in this browser's local storage">
            <span className="storage-bar">
              <span style={{ width: `${Math.min(100, (used / QUOTA) * 100)}%` }} />
            </span>
            <span className="muted tiny">
              {saves.length} {saves.length === 1 ? "save" : "saves"} · {megabytes(used)} of about {megabytes(QUOTA)}
            </span>
          </span>
          <input
            ref={file}
            type="file"
            accept="application/json,.json"
            hidden
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = "";
              if (f) void importFile(f);
            }}
          />
        </footer>
        {dragging && (
          <div className="drop-veil" aria-hidden="true">
            <Glyph name="scroll" size={34} />
            Drop to add this saved game
          </div>
        )}
      </div>
    </Modal>
  );
}

interface SummaryProps {
  preview: Preview | undefined;
  stats: SaveStats | undefined;
  species: string | null;
  turn: number;
  config: GameConfig;
  heading: ReactNode;
  when?: string;
}

/** A saved game's picture and figures. */
function Summary({ preview, stats, species, turn, config, heading, when }: SummaryProps) {
  const people = species ? CONTENT.species[species]?.name ?? "Unknown people" : "Unknown people";
  const facts: [string, string, string][] = stats
    ? [
        ["seedworld", "Colonies", `${stats.colonies}`],
        ["people", "Population", `${stats.population}`],
        ["atom", "Techs", `${stats.techs}`],
        ["frigate", "Ships", `${stats.ships}`],
        ["radar", "Explored", `${stats.explored} of ${stats.systems}`],
        ["banner", "Rivals left", `${stats.rivals}`],
      ]
    : [["banner", "Rivals", `${config.empires - 1}`]];
  return (
    <>
      <div className="save-hero">
        <div className="save-map">
          {preview ? (
            <>
              <SavePreview preview={preview} size={176} detailed />
              <span className="save-emblem">
                <SpeciesEmblem id={species} size={40} />
              </span>
            </>
          ) : (
            <SpeciesEmblem id={species} size={96} />
          )}
        </div>
        <div className="save-head">
          {heading}
          <div className="save-sub">
            {people} · {fmtCycle(turn)}
            {config.turnLimit !== null && ` of ${config.turnLimit}`}
            {stats?.over && <span className="slot-tag">finished</span>}
          </div>
          <div className="muted tiny">
            {capitalize(config.size)} cluster · {CONTENT.difficulty[config.difficulty]?.name ?? config.difficulty} rivals · seed {config.seed}
          </div>
          {when && (
            <div className="muted tiny" title={savedAt(when)}>
              Saved {savedAgo(when)}
            </div>
          )}
        </div>
      </div>
      <dl className="save-facts">
        {facts.map(([glyph, label, value]) => (
          <div key={label}>
            <dt>
              <Glyph name={glyph} size={14} />
              {label}
            </dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
      {!stats && <p className="muted tiny">This save couldn't be read for a closer look. It may be damaged, or from another version of the game.</p>}
    </>
  );
}

interface SaveFormProps extends Omit<SummaryProps, "heading" | "when"> {
  name: string;
  setName(name: string): void;
  replacing: SaveEntry | null;
  confirming: boolean;
  onSave(): void;
  onConfirm(): void;
  onCancel(): void;
  onExport(): void;
}

/** The game in progress, a name for it, and where it goes. */
function SaveForm({ name, setName, replacing, confirming, onSave, onConfirm, onCancel, onExport, ...summary }: SaveFormProps) {
  return (
    <form
      className="save-form"
      onSubmit={(e) => {
        e.preventDefault();
        if (confirming) onConfirm();
        else onSave();
      }}
    >
      <Summary
        {...summary}
        heading={
          <label className="save-name-field">
            <span className="muted tiny">{replacing ? "Rename and replace" : "Name"}</span>
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Name this save"
              maxLength={60}
              onFocus={(e) => e.currentTarget.select()}
              data-autofocus
            />
          </label>
        }
      />
      {confirming && replacing ? (
        <Ask
          text={`Replace “${replacing.name}” (${fmtCycle(replacing.turn)}) with this game? The old one can't be brought back.`}
          yes="Replace it"
          no="Cancel"
          onYes={onConfirm}
          onNo={onCancel}
        />
      ) : (
        <div className="save-actions">
          <button type="submit" className="primary">
            {replacing ? "Replace this save" : "Save"}
          </button>
          <button type="button" onClick={onExport} title="Download this game as a file">
            Export to file
          </button>
        </div>
      )}
    </form>
  );
}

function Ask({ text, yes, no, danger = false, onYes, onNo }: { text: string; yes: string; no: string; danger?: boolean; onYes(): void; onNo(): void }) {
  return (
    <div className={`save-ask${danger ? " danger" : ""}`} role="alert">
      <p>{text}</p>
      <div className="save-actions">
        <button type="button" className={danger ? "danger solid" : "primary"} onClick={onYes} autoFocus>
          {yes}
        </button>
        <button type="button" onClick={onNo}>
          {no}
        </button>
      </div>
    </div>
  );
}
