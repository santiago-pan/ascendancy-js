import { CONTENT, TECH_BRANCH_IDS, type TechId } from "@game/content";
import { type Command, type GameState, canResearchNow, empireIncome, researchEtas, researchPath } from "@game/sim";
import { useEffect, useMemo, useState } from "react";
import { PLAYER_ID } from "../../game/player";
import { RESOURCE_STYLE } from "../../render/palette";
import { BRANCH_STYLE, describeTech } from "./techText";

interface Props {
  game: GameState;
  onCommand(command: Command): void;
  onClose(): void;
}

const CARD_W = 206;
const CARD_H = 64;
const COL_W = CARD_W + 58;
const ROW_H = CARD_H + 12;
const LANE_PAD = 30;
const LEFT = 16;

type Status = "known" | "queued" | "available" | "locked";

interface Placed {
  id: TechId;
  x: number;
  y: number;
}

/** Lay techs out in tier columns and branch lanes; techs sharing a tier and branch stack vertically. */
function layout(): { placed: Map<TechId, Placed>; lanes: { branch: string; y: number; h: number }[]; width: number; height: number } {
  const placed = new Map<TechId, Placed>();
  const lanes: { branch: string; y: number; h: number }[] = [];
  let y = 0;
  for (const branch of TECH_BRANCH_IDS) {
    const techs = Object.entries(CONTENT.techs).filter(([, t]) => t.branch === branch);
    const byTier = new Map<number, TechId[]>();
    for (const [id, t] of techs) byTier.set(t.tier, [...(byTier.get(t.tier) ?? []), id]);
    const rows = Math.max(1, ...[...byTier.values()].map((v) => v.length));
    for (const [tier, ids] of byTier) {
      ids.forEach((id, i) => placed.set(id, { id, x: LEFT + (tier - 1) * COL_W, y: y + LANE_PAD + i * ROW_H }));
    }
    const h = LANE_PAD + rows * ROW_H + 8;
    lanes.push({ branch, y, h });
    y += h;
  }
  return { placed, lanes, width: LEFT + 5 * COL_W, height: y };
}

export function TechScreen({ game, onCommand, onClose }: Props) {
  const me = game.empires.find((e) => e.id === PLAYER_ID)!;
  const { known, queue } = me.research;
  const { placed, lanes, width, height } = useMemo(layout, []);
  const income = useMemo(() => empireIncome(game, PLAYER_ID).research, [game]);
  const etas = useMemo(() => researchEtas(game, PLAYER_ID), [game]);
  const [selected, setSelected] = useState<TechId | null>(queue[0] ?? null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && selected !== null) {
        e.stopImmediatePropagation();
        setSelected(null);
      }
    };
    window.addEventListener("keydown", onKey, { capture: true });
    return () => window.removeEventListener("keydown", onKey, { capture: true });
  }, [selected]);

  const status = (id: TechId): Status =>
    known.includes(id) ? "known" : queue.includes(id) ? "queued" : canResearchNow(id, known) ? "available" : "locked";

  // Highlight the selected tech's unresearched path.
  const path = useMemo(() => new Set(selected ? researchPath(selected, known) : []), [selected, known]);

  const queueTech = (id: TechId, position: "front" | "back") => onCommand({ type: "QueueResearch", tech: id, position });

  const head = queue[0];
  const headCost = head ? CONTENT.techs[head]!.cost : 0;

  return (
    <div className="overlay-screen">
      <header className="colony-header panel">
        <button onClick={onClose}>
          ← Back <kbd>Esc</kbd>
        </button>
        <div className="brand">Research</div>
        <div className="colony-stats">
          <div className="stat">
            <span className="small" style={{ color: RESOURCE_STYLE.research.color }}>
              Research
            </span>
            <strong>+{income}/turn</strong>
          </div>
          <div className="stat">
            <span className="muted small">Banked</span>
            <strong>{me.stockpile.research}</strong>
          </div>
          <div className="stat wide">
            <span className="muted small">Current</span>
            {head ? (
              <>
                <strong>{CONTENT.techs[head]!.name}</strong>
                <div className="bar">
                  <div
                    className="bar-fill"
                    style={{
                      width: `${Math.min(100, (me.stockpile.research / headCost) * 100)}%`,
                      background: RESOURCE_STYLE.research.color,
                    }}
                  />
                </div>
                <span className="muted tiny">
                  {Math.min(me.stockpile.research, headCost)} / {headCost} · {fmtEta(etas[0]!)}
                </span>
              </>
            ) : (
              <strong className="muted">Nothing queued: points are banked</strong>
            )}
          </div>
          <div className="stat">
            <span className="muted small">Known</span>
            <strong>
              {known.length} / {Object.keys(CONTENT.techs).length}
            </strong>
          </div>
        </div>
      </header>

      <div className="colony-body">
        <div className="tech-tree panel">
          <div className="tech-canvas" style={{ width, height: height + 24 }}>
            <div className="tier-heads">
              {[1, 2, 3, 4, 5].map((t) => (
                <div key={t} style={{ left: LEFT + (t - 1) * COL_W, width: CARD_W }}>
                  Tier {t}
                </div>
              ))}
            </div>
            <svg className="tech-edges" width={width} height={height + 24}>
              {Object.entries(CONTENT.techs).flatMap(([id, t]) =>
                t.prereqs.map((p) => {
                  const a = placed.get(p)!;
                  const b = placed.get(id)!;
                  const x1 = a.x + CARD_W;
                  const y1 = a.y + CARD_H / 2 + 24;
                  const x2 = b.x;
                  const y2 = b.y + CARD_H / 2 + 24;
                  const mid = (x1 + x2) / 2;
                  const hot = path.has(id) && (path.has(p) || known.includes(p));
                  const done = known.includes(id);
                  return (
                    <path
                      key={`${p}-${id}`}
                      d={`M${x1},${y1} C${mid},${y1} ${mid},${y2} ${x2},${y2}`}
                      className={`edge ${hot ? "hot" : done ? "done" : ""}`}
                    />
                  );
                }),
              )}
            </svg>
            {lanes.map((l) => (
              <div
                key={l.branch}
                className="lane"
                style={{ top: l.y + 24, height: l.h, borderColor: BRANCH_STYLE[l.branch as keyof typeof BRANCH_STYLE].color }}
              >
                <span style={{ color: BRANCH_STYLE[l.branch as keyof typeof BRANCH_STYLE].color }}>
                  {BRANCH_STYLE[l.branch as keyof typeof BRANCH_STYLE].label}
                </span>
              </div>
            ))}
            {[...placed.values()].map(({ id, x, y }) => {
              const t = CONTENT.techs[id]!;
              const st = status(id);
              const qi = queue.indexOf(id);
              return (
                <button
                  key={id}
                  className={`tech-card ${st} ${selected === id ? "selected" : ""} ${path.has(id) && selected !== id ? "on-path" : ""}`}
                  style={{ left: x, top: y + 24, width: CARD_W, height: CARD_H, borderLeftColor: BRANCH_STYLE[t.branch].color }}
                  onClick={() => setSelected(id)}
                  onDoubleClick={() => st !== "known" && st !== "queued" && queueTech(id, "back")}
                  title="Click for details · double-click to queue"
                >
                  <span className="tech-name">{t.name}</span>
                  <span className="tech-cost">{st === "known" ? "✓" : t.cost}</span>
                  <span className="tech-unlocks">
                    {describeTech(t)
                      .map((d) => d.text)
                      .join(" · ")}
                  </span>
                  {qi >= 0 && <span className="tech-queue-num">{qi + 1}</span>}
                </button>
              );
            })}
          </div>
        </div>

        <aside className="colony-side panel">
          {selected ? (
            <TechDetails
              id={selected}
              status={status(selected)}
              known={known}
              queue={queue}
              onQueue={(position) => queueTech(selected, position)}
              onDequeue={() => onCommand({ type: "DequeueResearch", tech: selected })}
            />
          ) : (
            <p className="muted small">Select a tech to see what it does. Double-click a tech to queue it.</p>
          )}

          <h3>Research queue</h3>
          {queue.length === 0 ? (
            <p className="muted small">Empty. Research is banked until you queue something.</p>
          ) : (
            <ol className="queue">
              {queue.map((id, i) => (
                <li key={id}>
                  <span className="tech-dot" style={{ background: BRANCH_STYLE[CONTENT.techs[id]!.branch].color }} />
                  <button className="link" onClick={() => setSelected(id)}>
                    {CONTENT.techs[id]!.name}
                  </button>
                  <span className="muted small">{fmtEta(etas[i]!)}</span>
                  <button
                    className="link cancel"
                    onClick={() => onCommand({ type: "DequeueResearch", tech: id })}
                    aria-label="Remove"
                  >
                    ×
                  </button>
                </li>
              ))}
            </ol>
          )}
        </aside>
      </div>
    </div>
  );
}

function fmtEta(turns: number): string {
  if (!Number.isFinite(turns)) return "never";
  return `${turns} turn${turns === 1 ? "" : "s"}`;
}

function TechDetails(p: {
  id: TechId;
  status: Status;
  known: readonly TechId[];
  queue: readonly TechId[];
  onQueue(position: "front" | "back"): void;
  onDequeue(): void;
}) {
  const t = CONTENT.techs[p.id]!;
  // Prerequisites that queueing this would add; ones already queued aren't news.
  const missing = researchPath(p.id, p.known)
    .slice(0, -1)
    .filter((m) => !p.queue.includes(m));
  return (
    <section className="tech-details">
      <div className="muted small" style={{ color: BRANCH_STYLE[t.branch].color }}>
        {BRANCH_STYLE[t.branch].label} · tier {t.tier}
      </div>
      <h2>{t.name}</h2>
      <p className="muted small">{t.description}</p>
      <dl className="breakdown">
        <dt>Cost</dt>
        <dd>{t.cost} research</dd>
        <dt>Requires</dt>
        <dd>{t.prereqs.length ? t.prereqs.map((r) => CONTENT.techs[r]!.name).join(", ") : "nothing"}</dd>
      </dl>
      <ul className="tech-effects">
        {describeTech(t).map((d, i) => (
          <li key={i}>
            <span className={`effect-kind ${d.kind}`}>
              {d.kind === "building" ? "Building" : d.kind === "part" ? "Ship part" : "Effect"}
            </span>
            {d.text}
            {d.kind === "part" && <span className="muted tiny"> (ships arrive in M5)</span>}
          </li>
        ))}
      </ul>
      {p.status === "known" ? (
        <p className="known-line">Researched</p>
      ) : (
        <div className="tech-actions">
          <button className="primary" onClick={() => p.onQueue("front")}>
            Research next
          </button>
          {p.status !== "queued" && <button onClick={() => p.onQueue("back")}>Add to queue</button>}
          {p.status === "queued" && (
            <button className="danger" onClick={p.onDequeue}>
              Remove from queue
            </button>
          )}
        </div>
      )}
      {missing.length > 0 && p.status !== "known" && p.status !== "queued" && (
        <p className="muted small">Also queues: {missing.map((m) => CONTENT.techs[m]!.name).join(", ")}</p>
      )}
    </section>
  );
}
