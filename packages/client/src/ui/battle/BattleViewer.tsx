import { CONTENT } from "@game/content";
import type { BattleReport, Combatant, GameState } from "@game/sim";
import { useEffect, useMemo, useState } from "react";
import { colorOf, empireName } from "../../game/knowledge";
import { PLAYER_ID } from "../../game/player";
import { hex } from "../../render/palette";

interface Props {
  game: GameState;
  report: BattleReport;
  onClose(): void;
}

export type Outcome = "victory" | "defeat" | "draw";

/** How a battle went for the player: did their side, or only the enemy's, come out of it with anything left? */
export function battleOutcome(report: BattleReport): Outcome {
  const alive = (mine: boolean) =>
    report.combatants.some((c) => (c.empireId === PLAYER_ID) === mine && report.final[c.key]! > 0);
  const me = alive(true);
  const them = alive(false);
  return me && !them ? "victory" : them && !me ? "defeat" : "draw";
}

const OUTCOME_TEXT: Record<Outcome, string> = { victory: "Victory", defeat: "Defeat", draw: "Inconclusive" };

/** Hit points of every combatant after `round` rounds (0 = as the battle began). */
function hpAt(report: BattleReport, round: number): Map<string, number> {
  const hp = new Map(report.combatants.map((c) => [c.key, c.hp]));
  for (const r of report.rounds.slice(0, round)) {
    for (const s of r.shots) hp.set(s.to, Math.max(0, hp.get(s.to)! - s.damage));
  }
  return hp;
}

/** Replays a battle round by round from its report. */
export function BattleViewer({ game, report, onClose }: Props) {
  const total = report.rounds.length;
  const [round, setRound] = useState(0);
  const [playing, setPlaying] = useState(true);

  useEffect(() => {
    if (!playing) return;
    if (round >= total) {
      setPlaying(false);
      return;
    }
    const t = setTimeout(() => setRound((r) => r + 1), 900);
    return () => clearTimeout(t);
  }, [playing, round, total]);

  const hp = useMemo(() => hpAt(report, round), [report, round]);
  const current = round > 0 ? report.rounds[round - 1]! : null;
  const firing = new Set(current?.shots.map((s) => s.from));
  const hit = new Set(current?.shots.map((s) => s.to));
  const byKey = new Map(report.combatants.map((c) => [c.key, c]));
  const outcome = battleOutcome(report);
  const system = game.galaxy.systems[report.systemId]!.name;

  // The player's side first.
  const sides = [...report.empires].sort((a, b) => (a === PLAYER_ID ? -1 : b === PLAYER_ID ? 1 : a < b ? -1 : 1));

  return (
    <div className="overlay-screen battle">
      <header className="colony-header panel">
        <button onClick={onClose}>
          ← Back <kbd>Esc</kbd>
        </button>
        <div className="brand">Battle at {system}</div>
        <div className={`battle-outcome ${outcome}`}>{OUTCOME_TEXT[outcome]}</div>
      </header>

      <div className="battle-body">
        <div className="battle-sides">
          {sides.map((empireId) => (
            <section key={empireId} className="panel battle-side">
              <h3 style={{ color: hex(colorOf(game, empireId)) }}>{empireName(game, empireId)}</h3>
              <ul>
                {report.combatants
                  .filter((c) => c.empireId === empireId)
                  .map((c) => (
                    <CombatantCard
                      key={c.key}
                      c={c}
                      hp={hp.get(c.key)!}
                      firing={firing.has(c.key)}
                      hit={hit.has(c.key)}
                    />
                  ))}
              </ul>
            </section>
          ))}
        </div>

        <section className="panel battle-log">
          <div className="battle-controls">
            <button onClick={() => (setPlaying(false), setRound(0))} title="Start">
              ⏮
            </button>
            <button onClick={() => (setPlaying(false), setRound((r) => Math.max(0, r - 1)))} title="Previous round">
              ◀
            </button>
            <button
              className="primary"
              onClick={() => {
                if (round >= total) setRound(0);
                setPlaying((p) => !p);
              }}
            >
              {playing ? "Pause" : round >= total ? "Replay" : "Play"}
            </button>
            <button onClick={() => (setPlaying(false), setRound((r) => Math.min(total, r + 1)))} title="Next round">
              ▶
            </button>
            <button onClick={() => (setPlaying(false), setRound(total))} title="End">
              ⏭
            </button>
            <span className="muted small">
              {round === 0 ? "Before the battle" : `Round ${round} of ${total}`}
            </span>
          </div>

          <h3>{current ? `Round ${round}` : "Forces"}</h3>
          {current ? (
            <ul>
              {summarise(current.shots).map((s, i) => (
                <li key={i}>
                  <span style={{ color: hex(colorOf(game, byKey.get(s.from)!.empireId)) }}>{byKey.get(s.from)!.name}</span>{" "}
                  <span className="muted">→</span> {byKey.get(s.to)!.name}{" "}
                  <span className="muted small">
                    {s.count > 1 ? `${s.count} hits, ` : ""}
                    {s.damage} damage
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="muted small">
              {report.combatants.length} combatants. A battle lasts up to {CONTENT.combat.maxRounds} rounds; every gun fires
              each round at a random enemy, and shields soak part of each hit.
            </p>
          )}
          {round >= total && <p className="small battle-final">{finalLine(report, game)}</p>}
        </section>
      </div>
    </div>
  );
}

function CombatantCard({ c, hp, firing, hit }: { c: Combatant; hp: number; firing: boolean; hit: boolean }) {
  const pct = c.maxHp > 0 ? Math.round((hp / c.maxHp) * 100) : 0;
  const down = hp === 0;
  return (
    <li className={`combatant ${down ? "down" : ""} ${firing ? "firing" : ""} ${hit ? "hit" : ""}`}>
      <span className="combatant-kind">{c.kind === "colony" ? "◉" : "▲"}</span>
      <span className="combatant-name">{c.name}</span>
      <span className="muted small">
        {down ? (c.kind === "colony" ? "silenced" : "destroyed") : `${hp} / ${c.maxHp}`}
      </span>
      <div className="bar">
        <div
          className="bar-fill"
          style={{ width: `${pct}%`, background: pct > 50 ? "#80ed99" : pct > 20 ? "#ffd166" : "#ff6b6b" }}
        />
      </div>
      <span className="muted tiny">
        {c.weapons.length > 0 ? `guns ${c.weapons.join(" + ")}` : "unarmed"}
        {c.shield > 0 ? ` · shield ${c.shield}` : ""}
      </span>
    </li>
  );
}

/** Group a round's shots by shooter and target. */
function summarise(shots: BattleReport["rounds"][number]["shots"]) {
  const out = new Map<string, { from: string; to: string; damage: number; count: number }>();
  for (const s of shots) {
    const k = `${s.from}>${s.to}`;
    const e = out.get(k) ?? { from: s.from, to: s.to, damage: 0, count: 0 };
    e.damage += s.damage;
    e.count += 1;
    out.set(k, e);
  }
  return [...out.values()];
}

function finalLine(report: BattleReport, game: GameState): string {
  const lost = (empireId: string) =>
    report.combatants.filter((c) => c.empireId === empireId && c.kind === "ship" && report.final[c.key] === 0).length;
  return report.empires
    .map((e) => {
      const n = lost(e);
      return `${empireName(game, e)} lost ${n} ship${n === 1 ? "" : "s"}`;
    })
    .join(" · ");
}
