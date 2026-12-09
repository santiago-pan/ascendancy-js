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
import { useEffect, useMemo, useRef, useState } from "react";
import { colorOf, player } from "../../game/knowledge";
import { ShipPreview } from "../../render/ShipPreview";
import { type ShipLook, type ShipRole, shipLook } from "../../render/shipModels";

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

const ROLE_LABEL: Record<ShipRole, string> = {
  warship: "Warship",
  colony: "Colony ship",
  scout: "Scout",
  troop: "Troop ship",
  hauler: "Unarmed",
};

/** Damage a round on average, after each gun's chance to miss (before shields and armour). */
function roundDamage(parts: readonly PartId[]): number {
  let sum = 0;
  for (const id of parts) {
    const p = CONTENT.parts[id];
    if (p?.category === "weapon") sum += p.attack * (p.accuracy ?? CONTENT.combat.accuracy);
  }
  return Math.round(sum * 10) / 10;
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

const sameParts = (a: readonly PartId[], b: readonly PartId[]) => a.length === b.length && [...a].sort().join() === [...b].sort().join();

/** The numbers the designer shows for a design, and compares between designs. */
function figures(d: Pick<Draft, "hull" | "parts">) {
  const s = designStats(d);
  return { ...s, damage: roundDamage(d.parts) };
}
type Figures = ReturnType<typeof figures>;

/** Design ships: pick a hull, fill its slots with researched parts, name it and save. */
export function ShipDesigner({ game, onCommand, onClose }: Props) {
  const me = player(game);
  const known = me.research.known;
  const [draft, setDraft] = useState<Draft>({ name: "", hull: HULLS[0]![0], parts: [] });
  /** The saved design this draft was started from, to compare against. */
  const [from, setFrom] = useState<ShipDesign | null>(null);

  const hull = CONTENT.parts[draft.hull]!;
  const slots = hull.category === "hull" ? hull.slots : 0;
  const stats = figures(draft);
  const base = from ? figures(from) : null;
  const look = shipLook(draft);
  const twin = me.designs.find((d) => d.hull === draft.hull && sameParts(d.parts, draft.parts));
  const problem =
    designProblem(draft.name, draft.hull, draft.parts, known) ??
    (me.designs.some((d) => d.name === draft.name.trim()) ? "a design with that name exists" : null) ??
    (me.designs.length >= CONTENT.ships.maxDesigns ? `at most ${CONTENT.ships.maxDesigns} designs` : null);

  // Bars measure against the best of your designs, so a new one reads as better or worse than what you fly.
  const best = useMemo(() => {
    const all = me.designs.map(figures);
    const top = (f: (x: Figures) => number) => Math.max(1, ...all.map(f));
    return { damage: top((x) => x.damage), hp: top((x) => x.hp), shield: top((x) => x.shield), speed: top((x) => x.speed), cost: top((x) => x.cost) };
  }, [me.designs]);

  const edit = (next: Partial<Draft>) => setDraft((d) => ({ ...d, ...next }));
  const addPart = (id: PartId) => draft.parts.length < slots && edit({ parts: [...draft.parts, id] });
  const removePart = (i: number) => edit({ parts: draft.parts.filter((_, j) => j !== i) });
  const setHull = (id: PartId) => {
    const h = CONTENT.parts[id]!;
    edit({ hull: id, parts: h.category === "hull" ? draft.parts.slice(0, h.slots) : [] });
  };
  const load = (d: ShipDesign) => {
    setDraft({ name: copyName(me.designs, d.name), hull: d.hull, parts: [...d.parts] });
    setFrom(d);
  };
  const fresh = () => {
    setDraft({ name: "", hull: draft.hull, parts: [] });
    setFrom(null);
  };
  const save = () => {
    if (problem) return;
    onCommand({ type: "DesignShip", name: draft.name.trim(), hull: draft.hull, parts: draft.parts });
    fresh();
  };
  const count = (id: PartId) => draft.parts.filter((p) => p === id).length;
  const full = draft.parts.length >= slots;

  return (
    <div className="overlay-screen designer">
      <header className="colony-header panel">
        <button onClick={onClose}>
          ← Back <kbd>Esc</kbd>
        </button>
        <div className="brand">Ship designs</div>
        <div className="muted small">
          {me.designs.length} / {CONTENT.ships.maxDesigns} designs · new designs can be built at once
        </div>
      </header>

      <div className="designer-body">
        <aside className="panel designer-list">
          <h3>Your designs</h3>
          <button className="designer-new" onClick={fresh}>
            + New design
          </button>
          <ul>
            {me.designs.map((d) => {
              const f = figures(d);
              const role = shipLook(d).role;
              return (
                <li key={d.id}>
                  <button className={`row design-row ${from?.id === d.id ? "active" : ""}`} onClick={() => load(d)} title="Start a new design from this one">
                    <span className="design-row-top">
                      <span className="design-row-name">{d.name}</span>
                      <span className={`role-tag role-${role}`}>{ROLE_LABEL[role]}</span>
                    </span>
                    <span className="muted small">
                      {CONTENT.parts[d.hull]!.name.replace(/ Hull$/, "")} · {f.attack > 0 ? `${f.attack} attack · ` : ""}
                      {f.hp} hp · {f.speed > 0 ? `${f.speed} ly` : "in system"} · {f.cost} ind
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
          <p className="muted small">Pick a design to start a new one from it. Saved designs can't be changed.</p>
        </aside>

        <section className="panel designer-editor">
          <div className="designer-hulls">
            {HULLS.map(([id, h]) => {
              const ok = partAvailable(id, known);
              if (h.category !== "hull") return null;
              return (
                <button key={id} className={`hull-card ${draft.hull === id ? "active" : ""}`} disabled={!ok} onClick={() => setHull(id)}>
                  <span className="hull-card-top">
                    <strong>{h.name}</strong>
                    <span className="hull-slots">{h.slots} slots</span>
                  </span>
                  <span className="muted small">{ok ? `${h.structure} structure · mass ${h.mass} · ${h.cost} ind` : needs(id)}</span>
                </button>
              );
            })}
          </div>

          <div className="designer-stage">
            <div className="designer-view">
              <PreviewCanvas look={look} color={colorOf(game, me.id)} />
              <div className="designer-view-caption">
                <strong>{draft.name.trim() || "Unnamed design"}</strong>
                <span className={`role-tag role-${look.role}`}>{ROLE_LABEL[look.role]}</span>
                {from && <span className="muted small">from {from.name}</span>}
              </div>
              <div className="designer-view-hint muted small">Drag to turn</div>
            </div>

            <div className="designer-figures">
              <Figure label="Damage a round" value={stats.damage} max={best.damage} was={base?.damage} note={`${stats.attack} attack, less misses`} tone="weapon" />
              <Figure label="Hit points" value={stats.hp} max={best.hp} was={base?.hp} note={`${stats.structure} structure + ${stats.armor} armour`} tone="armor" />
              <Figure label="Shield" value={stats.shield} max={best.shield} was={base?.shield} note="stops this much of every hit" tone="shield" />
              <Figure
                label="Speed"
                value={stats.speed}
                max={best.speed}
                was={base?.speed}
                unit=" ly/cycle"
                note={stats.speed > 0 ? `${stats.thrust} thrust ÷ mass ${stats.mass}` : "no lane drive: stays in its system"}
                tone="drive"
              />
              <Figure label="Cost" value={stats.cost} max={best.cost} was={base?.cost} unit=" industry" lowerIsBetter tone="cost" />
              {(stats.colonize > 0 || stats.sensor > 0 || stats.troops > 0) && (
                <div className="figure special">
                  <span className="figure-label">Carries</span>
                  <span>
                    {[
                      stats.colonize > 0 && "a colony pod",
                      stats.sensor > 0 && `sensors that see ${stats.sensor} jump${stats.sensor > 1 ? "s" : ""} out`,
                      stats.troops > 0 && `${stats.troops} troops`,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </span>
                </div>
              )}
              <p className="muted small figures-foot">Bars compare with the best of your designs{base ? `; arrows with ${from!.name}` : ""}.</p>
            </div>
          </div>

          <h3 className="slots-title">
            Slots
            <span className={`slots-count ${full ? "full" : ""}`}>
              {draft.parts.length} / {slots}
            </span>
            <span className="muted small">click a part on the right to fit it, click a fitted part to take it out</span>
          </h3>
          <div className="slot-grid">
            {Array.from({ length: slots }, (_, i) => {
              const id = draft.parts[i];
              const p = id ? CONTENT.parts[id] : undefined;
              return p ? (
                <button key={i} className={`slot filled cat-${p.category}`} onClick={() => removePart(i)} title="Take it out">
                  <strong>{p.name}</strong>
                  <span className="muted small">{partSummary(p)}</span>
                  <span className="slot-x" aria-hidden>
                    ×
                  </span>
                </button>
              ) : (
                <div key={i} className="slot empty">
                  {i === draft.parts.length ? "next part goes here" : ""}
                </div>
              );
            })}
          </div>

          <div className="design-save">
            <input
              value={draft.name}
              placeholder="Name this design"
              maxLength={30}
              onChange={(e) => setDraft((d) => ({ ...d, name: e.target.value }))}
              onKeyDown={(e) => e.key === "Enter" && save()}
              aria-label="Design name"
            />
            <button className="save-design" disabled={problem !== null} onClick={save}>
              Save design
            </button>
            <span className={`design-save-note small ${problem && (draft.name.trim() !== "" || draft.parts.length > 0) ? "warn" : "muted"}`}>
              {problem
                ? draft.name.trim() === "" && draft.parts.length === 0
                  ? "Pick a hull, fit parts and name it."
                  : `Can't save yet: ${problem}.`
                : twin
                  ? `Same parts as ${twin.name}.`
                  : "Ready to save."}
            </span>
          </div>
        </section>

        <aside className="panel designer-parts">
          {full && <p className="parts-full small">All {slots} slots are full: take a part out to fit another.</p>}
          {COMPONENT_CATEGORIES.map((cat) => (
            <section key={cat.id}>
              <h3>{cat.label}</h3>
              <ul>
                {PARTS.filter(([, p]) => p.category === cat.id).map(([id, p]) => {
                  const ok = partAvailable(id, known);
                  const n = count(id);
                  return (
                    <li key={id}>
                      <button
                        className={`part-item cat-${p.category} ${ok ? "" : "locked"}`}
                        disabled={!ok || full}
                        title={ok ? p.description : needs(id)}
                        onClick={() => addPart(id)}
                      >
                        <span className="part-item-top">
                          <span>{p.name}</span>
                          {n > 0 && <span className="part-count">×{n}</span>}
                          <span className="part-cost">{ok ? `${p.cost} ind` : "locked"}</span>
                        </span>
                        <span className="muted small">{ok ? partSummary(p) : needs(id)}</span>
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

/** One figure of the design: its value, a bar against your best design, and how it moved from the design it came from. */
function Figure(props: {
  label: string;
  value: number;
  max: number;
  was?: number | undefined;
  unit?: string;
  note?: string;
  lowerIsBetter?: boolean;
  tone: "weapon" | "armor" | "shield" | "drive" | "cost";
}) {
  const { label, value, max, was, unit = "", note, lowerIsBetter = false, tone } = props;
  const delta = was === undefined ? 0 : Math.round((value - was) * 10) / 10;
  const good = lowerIsBetter ? delta < 0 : delta > 0;
  return (
    <div className="figure">
      <span className="figure-label">{label}</span>
      <span className="figure-value">
        {value}
        <span className="muted small">{unit}</span>
        {delta !== 0 && (
          <span className={`figure-delta ${good ? "up" : "down"}`}>
            {delta > 0 ? "▲" : "▼"} {Math.abs(delta)}
          </span>
        )}
      </span>
      <span className={`figure-bar tone-${tone}`}>
        <span style={{ width: `${Math.min(100, (value / Math.max(max, value, 1)) * 100)}%` }} />
      </span>
      {note && <span className="figure-note muted small">{note}</span>}
    </div>
  );
}

/** The turning 3D model of the draft. */
function PreviewCanvas({ look, color }: { look: ShipLook; color: number }) {
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<ShipPreview | null>(null);
  useEffect(() => {
    const v = new ShipPreview(host.current!, color);
    view.current = v;
    return () => {
      v.dispose();
      view.current = null;
    };
  }, [color]);
  useEffect(() => {
    view.current?.setLook(look);
  });
  return <div className="designer-canvas" ref={host} />;
}
