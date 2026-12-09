import { CONTENT, type Part, type PartCategory, type PartId } from "@game/content";
import {
  type Command,
  type GameState,
  PART_UNLOCKED_BY,
  type ShipDesign,
  designProblem,
  designStats,
  partAvailable,
} from "@game/sim";
import { useState } from "react";
import { player } from "../../game/knowledge";

interface Props {
  game: GameState;
  onCommand(command: Command): void;
  onClose(): void;
}

const COMPONENT_CATEGORIES: { id: Exclude<PartCategory, "hull">; label: string }[] = [
  { id: "drive", label: "Drives" },
  { id: "weapon", label: "Weapons" },
  { id: "shield", label: "Shields" },
  { id: "armor", label: "Armor" },
  { id: "special", label: "Special" },
];

const PARTS = Object.entries(CONTENT.parts) as [PartId, Part][];
const HULLS = PARTS.filter(([, p]) => p.category === "hull");

export function partSummary(p: Part): string {
  switch (p.category) {
    case "hull":
      return `${p.slots} slots · mass ${p.mass} · structure ${p.structure}`;
    case "drive":
      return `thrust ${p.thrust}`;
    case "weapon":
      return [
        `attack ${p.attack}`,
        `${Math.round((p.accuracy ?? CONTENT.combat.accuracy) * 100)}% to hit`,
        ...(p.pierce ? [`pierces ${p.pierce} shield`] : []),
        ...(p.drain ? [`strips ${p.drain} shield a hit`] : []),
      ].join(" · ");
    case "shield":
      return `shield ${p.shield}`;
    case "armor":
      return `armor ${p.armor}`;
    case "special":
      return p.ability === "colonize" ? "founds a colony" : p.ability === "sensor" ? `sensors +${p.amount} jump` : `${p.amount} troops`;
  }
}

function needs(id: PartId): string {
  const tech = PART_UNLOCKED_BY.get(id);
  return tech ? `Needs ${CONTENT.techs[tech]!.name}` : "";
}

interface Draft {
  name: string;
  hull: PartId;
  parts: PartId[];
}

function copyName(designs: readonly ShipDesign[], base: string): string {
  for (let n = 2; ; n++) {
    const name = `${base.replace(/ Mk \d+$/, "")} Mk ${n}`;
    if (!designs.some((d) => d.name === name)) return name;
  }
}

/** Design ships: pick a hull, fill its slots with researched parts, name it and save. */
export function ShipDesigner({ game, onCommand, onClose }: Props) {
  const me = player(game);
  const known = me.research.known;
  const [draft, setDraft] = useState<Draft>({ name: "", hull: HULLS[0]![0], parts: [] });
  const [viewing, setViewing] = useState<number | null>(null);

  const hull = CONTENT.parts[draft.hull]!;
  const slots = hull.category === "hull" ? hull.slots : 0;
  const stats = designStats(draft);
  const problem =
    designProblem(draft.name, draft.hull, draft.parts, known) ??
    (me.designs.some((d) => d.name === draft.name.trim()) ? "a design with that name exists" : null) ??
    (me.designs.length >= CONTENT.ships.maxDesigns ? `at most ${CONTENT.ships.maxDesigns} designs` : null);

  const edit = (next: Partial<Draft>) => {
    setDraft((d) => ({ ...d, ...next }));
    setViewing(null);
  };
  const addPart = (id: PartId) => draft.parts.length < slots && edit({ parts: [...draft.parts, id] });
  const removePart = (i: number) => edit({ parts: draft.parts.filter((_, j) => j !== i) });
  const setHull = (id: PartId) => {
    const h = CONTENT.parts[id]!;
    edit({ hull: id, parts: h.category === "hull" ? draft.parts.slice(0, h.slots) : [] });
  };
  const load = (d: ShipDesign) => {
    setDraft({ name: copyName(me.designs, d.name), hull: d.hull, parts: [...d.parts] });
    setViewing(d.id);
  };
  const save = () => {
    if (problem) return;
    onCommand({ type: "DesignShip", name: draft.name.trim(), hull: draft.hull, parts: draft.parts });
    setDraft({ name: "", hull: draft.hull, parts: [] });
  };

  return (
    <div className="overlay-screen designer">
      <header className="colony-header panel">
        <button onClick={onClose}>
          ← Back <kbd>Esc</kbd>
        </button>
        <div className="brand">Ship designs</div>
        <div className="muted small">
          {me.designs.length} / {CONTENT.ships.maxDesigns} designs · new designs take effect at once
        </div>
      </header>

      <div className="designer-body">
        <aside className="panel designer-list">
          <h3>Your designs</h3>
          <ul>
            {me.designs.map((d) => {
              const s = designStats(d);
              return (
                <li key={d.id}>
                  <button className={`row ${viewing === d.id ? "active" : ""}`} onClick={() => load(d)}>
                    <span>{d.name}</span>
                    <span className="muted small">
                      {CONTENT.parts[d.hull]!.name} · {s.cost} ind · {s.speed > 0 ? `${s.speed} ly/cycle` : "stays in system"}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
          <p className="muted small">Click a design to start a new one from it.</p>
          <button onClick={() => edit({ name: "", parts: [] })}>New design</button>
        </aside>

        <section className="panel designer-editor">
          <h3>Hull</h3>
          <div className="hull-row">
            {HULLS.map(([id, h]) => {
              const ok = partAvailable(id, known);
              return (
                <button
                  key={id}
                  className={`hull-card ${draft.hull === id ? "active" : ""}`}
                  disabled={!ok}
                  onClick={() => setHull(id)}
                >
                  <strong>{h.name}</strong>
                  <span className="muted small">{ok ? `${partSummary(h)} · ${h.cost} ind` : needs(id)}</span>
                </button>
              );
            })}
          </div>

          <h3>
            Slots <span className="muted small">({draft.parts.length} / {slots})</span>
          </h3>
          <div className="slot-grid">
            {Array.from({ length: slots }, (_, i) => {
              const id = draft.parts[i];
              const p = id ? CONTENT.parts[id] : undefined;
              return p ? (
                <button key={i} className={`slot filled cat-${p.category}`} onClick={() => removePart(i)} title="Remove">
                  <strong>{p.name}</strong>
                  <span className="muted small">{partSummary(p)}</span>
                  <span className="slot-x">×</span>
                </button>
              ) : (
                <div key={i} className="slot empty">
                  empty
                </div>
              );
            })}
          </div>

          <dl className="design-stats">
            <dt>Cost</dt>
            <dd>{stats.cost} industry</dd>
            <dt>Speed</dt>
            <dd>
              {stats.speed} ly/cycle{" "}
              <span className="muted small">
                ({stats.thrust} thrust ÷ mass {stats.mass})
              </span>
            </dd>
            <dt>Attack</dt>
            <dd>{stats.attack}</dd>
            <dt>Defence</dt>
            <dd>
              {stats.structure} structure · {stats.armor} armor · {stats.shield} shield
            </dd>
            {(stats.colonize > 0 || stats.sensor > 0 || stats.troops > 0) && (
              <>
                <dt>Special</dt>
                <dd>
                  {[
                    stats.colonize > 0 && "colony pod",
                    stats.sensor > 0 && `sensors ${stats.sensor} jump${stats.sensor > 1 ? "s" : ""}`,
                    stats.troops > 0 && `${stats.troops} troops`,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </dd>
              </>
            )}
          </dl>
          {stats.speed === 0 && <p className="warn small">No lane drive: ships of this design can fly between the planets of the system they're built in, but can't reach another star.</p>}

          <div className="design-save">
            <input
              value={draft.name}
              placeholder="Design name"
              maxLength={30}
              onChange={(e) => setDraft((d) => ({ ...d, name: e.target.value }))}
              onKeyDown={(e) => e.key === "Enter" && save()}
              aria-label="Design name"
            />
            <button className="primary" disabled={problem !== null} onClick={save}>
              Save design
            </button>
          </div>
          {problem && draft.name.trim() !== "" && <p className="muted small">Can't save: {problem}</p>}
        </section>

        <aside className="panel designer-parts">
          {COMPONENT_CATEGORIES.map((cat) => (
            <section key={cat.id}>
              <h3>{cat.label}</h3>
              <ul>
                {PARTS.filter(([, p]) => p.category === cat.id).map(([id, p]) => {
                  const ok = partAvailable(id, known);
                  return (
                    <li key={id}>
                      <button
                        className={`part-item cat-${p.category}`}
                        disabled={!ok || draft.parts.length >= slots}
                        title={ok ? p.description : needs(id)}
                        onClick={() => addPart(id)}
                      >
                        <span>{p.name}</span>
                        <span className="muted small">{ok ? `${partSummary(p)} · ${p.cost} ind` : needs(id)}</span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </section>
          ))}
        </aside>
      </div>
    </div>
  );
}
