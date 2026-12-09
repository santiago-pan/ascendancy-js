import { CONTENT, TECH_BRANCH_IDS, type TechBranch, type TechId } from "@game/content";
import {
  type Command,
  type GameState,
  canResearchNow,
  empireIncome,
  researchEtas,
  researchNextPlan,
  researchPath,
  techCost,
} from "@game/sim";
import { type CSSProperties, type ReactNode, useEffect, useMemo, useState } from "react";
import { PLAYER_ID } from "../../game/player";
import { RESOURCE_STYLE } from "../../render/palette";
import { BRANCH_GLYPH, Glyph, TechIcon } from "./TechIcon";
import { BRANCH_STYLE, describeTech } from "./techText";

interface Props {
  game: GameState;
  onCommand(command: Command): void;
  onClose(): void;
}

const CARD_W = 204;
const CARD_H = 74;
const COL_W = CARD_W + 34;
const ROW_H = CARD_H + 12;
const LANE_PAD = 32;
const LEFT = 16;
const HEAD = 26;

type Status = "known" | "queued" | "available" | "locked";

interface Placed {
  id: TechId;
  x: number;
  y: number;
}

interface Lane {
  branch: TechBranch;
  y: number;
  h: number;
  techs: TechId[];
}

/** Lay techs out in tier columns and branch lanes; techs sharing a tier and branch stack vertically. */
function layout(): { placed: Map<TechId, Placed>; lanes: Lane[]; width: number; height: number } {
  const placed = new Map<TechId, Placed>();
  const lanes: Lane[] = [];
  let y = 0;
  for (const branch of TECH_BRANCH_IDS) {
    const techs = Object.entries(CONTENT.techs).filter(([, t]) => t.branch === branch);
    const byTier = new Map<number, TechId[]>();
    for (const [id, t] of techs) byTier.set(t.tier, [...(byTier.get(t.tier) ?? []), id]);
    const rows = Math.max(1, ...[...byTier.values()].map((v) => v.length));
    for (const [tier, ids] of byTier) {
      ids.forEach((id, i) => placed.set(id, { id, x: LEFT + (tier - 1) * COL_W, y: y + LANE_PAD + i * ROW_H }));
    }
    const h = LANE_PAD + rows * ROW_H + 6;
    lanes.push({ branch, y, h, techs: techs.map(([id]) => id) });
    y += h;
  }
  return { placed, lanes, width: LEFT + 4 * COL_W + CARD_W + 16, height: y };
}

/** Custom properties a card or panel reads its branch colour from. */
const branchVars = (branch: TechBranch) => ({ "--branch": BRANCH_STYLE[branch].color }) as CSSProperties;

export function TechScreen({ game, onCommand, onClose }: Props) {
  const me = game.empires.find((e) => e.id === PLAYER_ID)!;
  const { known, queue } = me.research;
  const { placed, lanes, width, height } = useMemo(layout, []);
  const income = useMemo(() => empireIncome(game, PLAYER_ID).research, [game]);
  const etas = useMemo(() => researchEtas(game, PLAYER_ID), [game]);
  const cost = useMemo(() => {
    const m = new Map<TechId, number>();
    for (const id of Object.keys(CONTENT.techs)) m.set(id, techCost(game, me, id));
    return m;
  }, [game, me]);
  // Turns each unknown tech would take if researched next, prerequisites included.
  const nextEta = useMemo(() => {
    const m = new Map<TechId, number>();
    for (const id of Object.keys(CONTENT.techs)) m.set(id, researchNextPlan(game, PLAYER_ID, id).at(-1)?.turns ?? 0);
    return m;
  }, [game]);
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
  const headCost = head ? cost.get(head)! : 0;
  const headPct = head ? Math.min(100, (me.stockpile.research / headCost) * 100) : 0;
  const total = Object.keys(CONTENT.techs).length;

  return (
    <div className="overlay-screen research-screen">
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
          <div className="stat wide research-current">
            {head ? (
              <>
                <ProgressRing pct={headPct} branch={CONTENT.techs[head]!.branch}>
                  <TechIcon id={head} branch={CONTENT.techs[head]!.branch} size={20} />
                </ProgressRing>
                <div>
                  <span className="muted small">Researching</span>
                  <strong>{CONTENT.techs[head]!.name}</strong>
                  <span className="muted tiny">
                    {Math.min(me.stockpile.research, headCost)} / {headCost} · {fmtTurns(etas[0]!)}
                  </span>
                </div>
              </>
            ) : (
              <div>
                <span className="muted small">Researching</span>
                <strong className="muted">Nothing: points are banked</strong>
              </div>
            )}
          </div>
          <div className="stat">
            <span className="muted small">Known</span>
            <strong>
              {known.length} / {total}
            </strong>
            <div className="bar">
              <div className="bar-fill" style={{ width: `${(known.length / total) * 100}%`, background: "#9cf2b0" }} />
            </div>
          </div>
        </div>
      </header>

      <div className="colony-body">
        <div className="tech-tree panel">
          <div className="tech-canvas" style={{ width, height: height + HEAD }}>
            <div className="tier-heads">
              {[1, 2, 3, 4, 5].map((t) => (
                <div key={t} style={{ left: LEFT + (t - 1) * COL_W, width: CARD_W }}>
                  Tier {roman(t)}
                </div>
              ))}
            </div>
            {lanes.map((l) => {
              const done = l.techs.filter((t) => known.includes(t)).length;
              return (
                <div key={l.branch} className="lane" style={{ top: l.y + HEAD, height: l.h, ...branchVars(l.branch) }}>
                  <span className="lane-label">
                    <Glyph name={BRANCH_GLYPH[l.branch]} size={14} strokeWidth={1.8} />
                    {BRANCH_STYLE[l.branch].label}
                    <span className="lane-count">
                      {done}/{l.techs.length}
                    </span>
                    <span className="lane-bar">
                      <span style={{ width: `${(done / l.techs.length) * 100}%` }} />
                    </span>
                  </span>
                </div>
              );
            })}
            <svg className="tech-edges" width={width} height={height + HEAD}>
              {Object.entries(CONTENT.techs).flatMap(([id, t]) =>
                t.prereqs.map((p) => {
                  const a = placed.get(p)!;
                  const b = placed.get(id)!;
                  const x1 = a.x + CARD_W;
                  const y1 = a.y + CARD_H / 2 + HEAD;
                  const x2 = b.x;
                  const y2 = b.y + CARD_H / 2 + HEAD;
                  const mid = (x1 + x2) / 2;
                  const hot = path.has(id) && (path.has(p) || known.includes(p));
                  const done = known.includes(id);
                  const queued = queue.includes(id) && (queue.includes(p) || known.includes(p));
                  return (
                    <path
                      key={`${p}-${id}`}
                      d={`M${x1},${y1} C${mid},${y1} ${mid},${y2} ${x2},${y2}`}
                      className={`edge ${hot ? "hot" : queued ? "queued" : done ? "done" : ""}`}
                    />
                  );
                }),
              )}
            </svg>
            {[...placed.values()].map(({ id, x, y }) => {
              const t = CONTENT.techs[id]!;
              const st = status(id);
              const qi = queue.indexOf(id);
              const turns = qi >= 0 ? etas[qi]! : nextEta.get(id)!;
              const prereqs = researchPath(id, known).length - 1;
              return (
                <button
                  key={id}
                  className={`tech-card ${st} ${selected === id ? "selected" : ""} ${path.has(id) && selected !== id ? "on-path" : ""}`}
                  style={{ left: x, top: y + HEAD, width: CARD_W, height: CARD_H, ...branchVars(t.branch) }}
                  onClick={() => setSelected(id)}
                  onDoubleClick={() => st !== "known" && st !== "queued" && queueTech(id, "back")}
                  title="Click for details · double-click to queue"
                >
                  <span className="tech-badge">
                    <TechIcon id={id} branch={t.branch} size={24} />
                    {st === "known" && (
                      <span className="badge-mark done">
                        <Glyph name="check" size={10} strokeWidth={3} />
                      </span>
                    )}
                    {st === "locked" && (
                      <span className="badge-mark">
                        <Glyph name="lock" size={10} strokeWidth={2.2} />
                      </span>
                    )}
                  </span>
                  <span className="tech-body">
                    <span className="tech-name">{t.name}</span>
                    <span className="tech-unlocks">
                      {describeTech(t)
                        .map((d) => d.text)
                        .join(" · ")}
                    </span>
                    {st === "known" ? (
                      <span className="tech-meta done">Researched</span>
                    ) : (
                      <span className="tech-meta">
                        <span className="tech-cost">{cost.get(id)} RP</span>
                        <span
                          className={`tech-eta ${qi >= 0 ? "queued" : ""}`}
                          title={
                            qi >= 0
                              ? "Turns until done, in queue order"
                              : prereqs > 0
                                ? `If researched next, with ${prereqs} prerequisite${prereqs === 1 ? "" : "s"} first`
                                : "If researched next"
                          }
                        >
                          <Glyph name="clock" size={11} strokeWidth={2} />
                          {fmtTurns(turns)}
                          {qi < 0 && prereqs > 0 && <span className="eta-extra">+{prereqs}</span>}
                        </span>
                      </span>
                    )}
                  </span>
                  {qi >= 0 && <span className="tech-queue-num">{qi + 1}</span>}
                  {qi === 0 && (
                    <span className="tech-progress">
                      <span style={{ width: `${headPct}%` }} />
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>

        <aside className="colony-side panel">
          {selected ? (
            <TechDetails
              key={selected}
              game={game}
              id={selected}
              status={status(selected)}
              cost={cost.get(selected)!}
              income={income}
              queueEta={queue.includes(selected) ? etas[queue.indexOf(selected)]! : null}
              queue={queue}
              onSelect={setSelected}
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
            <ol className="queue research-queue">
              {queue.map((id, i) => {
                const t = CONTENT.techs[id]!;
                return (
                  <li key={id} style={branchVars(t.branch)}>
                    <span className="queue-icon">
                      <TechIcon id={id} branch={t.branch} size={16} />
                    </span>
                    <button className="link" onClick={() => setSelected(id)}>
                      {t.name}
                    </button>
                    <span className="muted small" title={`Ready on turn ${game.turn + etas[i]!}`}>
                      {fmtTurns(etas[i]!)}
                    </span>
                    <button
                      className="link cancel"
                      onClick={() => onCommand({ type: "DequeueResearch", tech: id })}
                      aria-label="Remove"
                    >
                      ×
                    </button>
                    {i === 0 && (
                      <span className="queue-progress">
                        <span style={{ width: `${headPct}%` }} />
                      </span>
                    )}
                  </li>
                );
              })}
            </ol>
          )}
        </aside>
      </div>
    </div>
  );
}

function fmtTurns(turns: number): string {
  if (!Number.isFinite(turns)) return "never";
  return `${turns} turn${turns === 1 ? "" : "s"}`;
}

function roman(n: number): string {
  return ["I", "II", "III", "IV", "V", "VI"][n - 1] ?? String(n);
}

function ProgressRing({ pct, branch, children }: { pct: number; branch: TechBranch; children: ReactNode }) {
  const r = 17;
  const c = 2 * Math.PI * r;
  return (
    <span className="progress-ring" style={branchVars(branch)}>
      <svg width="42" height="42" viewBox="0 0 42 42">
        <circle cx="21" cy="21" r={r} className="ring-track" />
        <circle
          cx="21"
          cy="21"
          r={r}
          className="ring-fill"
          strokeDasharray={`${(pct / 100) * c} ${c}`}
          transform="rotate(-90 21 21)"
        />
      </svg>
      <span className="ring-icon">{children}</span>
    </span>
  );
}

const GIVES_GLYPH = { building: "building", part: "frigate", effect: "boost" } as const;
const GIVES_LABEL = { building: "Building", part: "Ship part", effect: "Effect" } as const;

function TechDetails(p: {
  game: GameState;
  id: TechId;
  status: Status;
  cost: number;
  income: number;
  queueEta: number | null;
  queue: readonly TechId[];
  onSelect(id: TechId): void;
  onQueue(position: "front" | "back"): void;
  onDequeue(): void;
}) {
  const t = CONTENT.techs[p.id]!;
  const plan = useMemo(() => researchNextPlan(p.game, PLAYER_ID, p.id), [p.game, p.id]);
  const next = plan.at(-1)?.turns ?? 0;
  // Prerequisites that queueing this would add; ones already queued aren't news.
  const missing = plan
    .slice(0, -1)
    .map((s) => s.tech)
    .filter((m) => !p.queue.includes(m));
  const discounted = p.cost < t.cost;

  return (
    <section className="tech-details" style={branchVars(t.branch)}>
      <div className="tech-hero">
        <div className={`hero-badge ${p.status}`}>
          <svg className="hero-ring" viewBox="0 0 88 88" aria-hidden>
            <circle cx="44" cy="44" r="41" />
          </svg>
          <TechIcon id={p.id} branch={t.branch} size={40} />
        </div>
        <div className="hero-text">
          <div className="hero-kicker">
            <Glyph name={BRANCH_GLYPH[t.branch]} size={12} strokeWidth={2} />
            {BRANCH_STYLE[t.branch].label} · tier {roman(t.tier)}
          </div>
          <h2>{t.name}</h2>
          <span className={`status-chip ${p.status}`}>
            {p.status === "known"
              ? "Researched"
              : p.status === "queued"
                ? `In queue · #${p.queue.indexOf(p.id) + 1}`
                : p.status === "available"
                  ? "Ready to research"
                  : "Needs prerequisites"}
          </span>
        </div>
      </div>

      <p className="muted small tech-desc">{t.description}</p>

      <ul className="tech-gives">
        {describeTech(t).map((d, i) => (
          <li key={i} className={d.kind}>
            <span className="gives-icon">
              <Glyph name={GIVES_GLYPH[d.kind]} size={16} />
            </span>
            <span>
              <span className="gives-kind">{GIVES_LABEL[d.kind]}</span>
              {d.text}
            </span>
          </li>
        ))}
      </ul>

      {p.status !== "known" && (
        <div className="tech-time">
          <div className="time-main">
            <Glyph name="clock" size={22} strokeWidth={1.8} />
            <div>
              <strong>{fmtTurns(p.queueEta ?? next)}</strong>
              <span className="muted small">
                {!Number.isFinite(p.queueEta ?? next)
                  ? "No research income: build Research Spires to make progress"
                  : p.queueEta !== null
                    ? `in queue order · ready on turn ${p.game.turn + p.queueEta}`
                    : `if researched next · ready on turn ${p.game.turn + next}`}
              </span>
            </div>
          </div>
          <div className="time-facts">
            <span>
              <b>{p.cost}</b> research{discounted && <span className="discount"> (half price: a contact knows it)</span>}
            </span>
            <span>
              <b>+{p.income}</b> per turn
            </span>
            {p.queueEta !== null && next !== p.queueEta && (
              <span>
                <b>{fmtTurns(next)}</b> if moved to the front
              </span>
            )}
          </div>
        </div>
      )}

      {plan.length > 1 && (
        <div className="tech-plan">
          <div className="plan-title">Path to {t.name}</div>
          <ol>
            {plan.map((s, i) => {
              const st = CONTENT.techs[s.tech]!;
              return (
                <li key={s.tech} style={branchVars(st.branch)} className={s.tech === p.id ? "target" : ""}>
                  <span className="plan-dot">
                    <TechIcon id={s.tech} branch={st.branch} size={14} />
                  </span>
                  <button className="link" onClick={() => p.onSelect(s.tech)}>
                    {st.name}
                  </button>
                  <span className="muted tiny">{Number.isFinite(s.turns) ? `turn ${p.game.turn + s.turns}` : "never"}</span>
                  {i < plan.length - 1 && <span className="plan-line" />}
                </li>
              );
            })}
          </ol>
        </div>
      )}

      <dl className="breakdown">
        <dt>Requires</dt>
        <dd>{t.prereqs.length ? t.prereqs.map((r) => CONTENT.techs[r]!.name).join(", ") : "nothing"}</dd>
      </dl>

      {p.status === "known" ? null : (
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
