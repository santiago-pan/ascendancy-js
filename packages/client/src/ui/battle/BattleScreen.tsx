import { CONTENT } from "@game/content";
import {
  type BattleReport,
  type Combatant,
  type GameState,
  type PendingBattle,
  type RoundOrders,
  autoOrders,
  battleStateAt,
  expectedDamage,
  hitChance,
} from "@game/sim";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { sound } from "../../audio/sound";
import { colorOf, empireName } from "../../game/knowledge";
import { PLAYER_ID } from "../../game/player";
import { reducedMotion } from "../../game/settings";
import { BattleView, type BattleUnit, type ShotFx } from "../../render/BattleView";
import { GameRenderer } from "../../render/GameRenderer";
import { STAR_COLORS, STAR_SCALE, hex } from "../../render/palette";
import { shipLook } from "../../render/shipModels";
import { visualSeed } from "../../render/shaders";
import { OUTCOME_TEXT, battleOutcome } from "./outcome";

interface Common {
  game: GameState;
  /** The battle so far (live) or all of it (replay). */
  report: BattleReport;
}

export type BattleScreenProps =
  | (Common & { mode: "replay"; onClose(): void })
  | (Common & {
      mode: "live";
      /** Waiting for the player's orders for its next round; null once the battle is over. */
      pending: PendingBattle | null;
      onOrders(orders: RoundOrders): void;
      /** Let the captains fight the rest of the battle. */
      onAutoResolve(): void;
      /** After the battle: back to the rest of the turn. */
      onContinue(): void;
    });

interface Orders {
  evade: boolean;
  targets: (string | null)[];
}

const rules = CONTENT.combat;
const pct = (x: number) => `${Math.round(x * 100)}%`;

/**
 * A battle in 3D. Live, it stops before each round for the player's orders:
 * a target for every gun, and whether ships evade. A replay plays a finished
 * battle round by round.
 */
export function BattleScreen(props: BattleScreenProps) {
  const { game, report, mode } = props;
  const live = mode === "live";
  const pending = live ? props.pending : null;
  const box = useRef<HTMLDivElement>(null);
  const view = useRef<BattleView | null>(null);
  const latest = useRef(props);
  latest.current = props;

  /** Rounds shown so far. */
  const [shown, setShown] = useState(0);
  const [animating, setAnimating] = useState(false);
  const [playing, setPlaying] = useState(mode === "replay");
  /** Once the captains take over, the remaining rounds play faster. */
  const [hurry, setHurry] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);
  const [inspect, setInspect] = useState<string | null>(null);
  const [orders, setOrders] = useState<Record<string, Orders>>({});
  const [ordersRound, setOrdersRound] = useState(-1);
  /** Guns ("key:index") and evasions ("key:evade") the player set by hand; the rest are re-planned every round. */
  const [manual, setManual] = useState<ReadonlySet<string>>(new Set());

  const byKey = useMemo(() => new Map(report.combatants.map((c) => [c.key, c])), [report]);
  const foes = useMemo(() => new Set(report.foes[PLAYER_ID] ?? []), [report]);
  const hostile = useCallback((a: string, b: string) => (report.foes[a] ?? []).includes(b), [report]);
  const mine = (c: Combatant) => c.empireId === PLAYER_ID;
  const state = useMemo(() => battleStateAt(report, shown), [report, shown]);
  const alive = (c: Combatant) => (state.hp[c.key] ?? 0) > 0;
  const system = game.galaxy.systems[report.systemId]!;
  const over = shown >= report.rounds.length && !animating && pending === null;
  const planning = live && pending !== null && !animating && shown === pending.round && shown >= report.rounds.length;

  // The scene: one per battle.
  const battleId = `${report.systemId}:${report.combatants.map((c) => c.key).join(",")}`;
  useEffect(() => {
    const sides = [...report.empires].sort((a, b) => (a === PLAYER_ID ? -1 : b === PLAYER_ID ? 1 : a < b ? -1 : 1));
    const units: BattleUnit[] = report.combatants.map((c) => {
      const planetId = c.kind === "colony" ? Number(c.key.slice(1)) : null;
      // A ship is named "Design · Fleet".
      const design =
        c.kind === "ship" ? game.empires.find((e) => e.id === c.empireId)?.designs.find((d) => d.name === c.name.split(" · ")[0]) : undefined;
      return {
        key: c.key,
        empireId: c.empireId,
        kind: c.kind,
        name: c.name,
        hull: c.hull,
        ...(design ? { look: shipLook(design) } : {}),
        color: colorOf(game, c.empireId),
        maxHp: c.maxHp,
        hp: c.hp,
        shield: c.shield,
        ...(planetId !== null ? { planet: { id: planetId, kind: game.galaxy.planets[planetId]!.kind } } : {}),
      };
    });
    const v = new BattleView(
      units,
      sides,
      { color: STAR_COLORS[system.starClass], scale: STAR_SCALE[system.starClass] },
      visualSeed(`${game.seed}:${report.systemId}`),
    );
    v.calm = reducedMotion();
    // Development only: lets the browser console frame shots of the battle.
    if (import.meta.env.DEV) (window as unknown as { __battle: unknown }).__battle = v;
    v.onSound = (s) => sound.play(s);
    const renderer = new GameRenderer(box.current!, {
      onHover: (r) => v.setHovered(r?.kind === "combatant" ? r.key : null),
      onClick: (r) => clickRef.current(r?.kind === "combatant" ? r.key : null),
      onDoubleClick: () => {},
    }, { idleFps: 60 }); // shots fly whether or not the player touches anything
    renderer.setView(v);
    view.current = v;
    setShown(0);
    return () => {
      renderer.setView(null);
      v.dispose();
      renderer.dispose();
      view.current = null;
    };
    // The scene is built from the battle as it began.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [battleId]);

  // The battle score while this is open.
  useEffect(() => {
    sound.setBattle(true);
    if (live) sound.play("battleStart");
    return () => sound.setBattle(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [battleId]);

  // Play rounds as they come in (live), or while playing (replay).
  useEffect(() => {
    const v = view.current;
    if (!v || animating || shown >= report.rounds.length) return;
    if (mode === "replay" && !playing) return;
    const round = report.rounds[shown]!;
    const before = battleStateAt(report, shown);
    const after = battleStateAt(report, shown + 1);
    const shield = { ...before.shield };
    const shots: ShotFx[] = round.shots.map((s) => {
      const fx: ShotFx = {
        from: s.from,
        to: s.to,
        weapon: byKey.get(s.from)!.guns[s.gun]?.part ?? "",
        hit: s.hit,
        damage: s.damage,
        shield: shield[s.to]!,
      };
      shield[s.to] = Math.max(0, shield[s.to]! - s.drain);
      return fx;
    });
    setAnimating(true);
    let cancelled = false;
    void v.playRound(shots, after.hp, after.shield, hurry ? 2.6 : mode === "replay" ? 1.15 : 1).then(() => {
      if (cancelled) return;
      setAnimating(false);
      setShown((n) => n + 1);
    });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [report, shown, playing, battleId]);

  // Stop the replay at the end.
  useEffect(() => {
    if (mode === "replay" && shown >= report.rounds.length && !animating) setPlaying(false);
  }, [mode, shown, report, animating]);

  // Fresh orders for each round: the captains' choice, keeping the player's own picks while they still make sense.
  useEffect(() => {
    if (!planning || ordersRound === pending!.round) return;
    const living = report.combatants.filter((c) => (pending!.hp[c.key] ?? 0) > 0).map((c) => ({ ...c, hp: pending!.hp[c.key]! }));
    const auto = autoOrders(PLAYER_ID, living, pending!.shield, rules, hostile);
    const isAlive = (k: string | null) => k !== null && (pending!.hp[k] ?? 0) > 0;
    const next: Record<string, Orders> = {};
    for (const c of living) {
      if (!mine(c)) continue;
      const prev = orders[c.key];
      const a = auto[c.key];
      next[c.key] = {
        evade: manual.has(`${c.key}:evade`) ? (prev?.evade ?? false) : (a?.evade ?? false),
        targets: c.guns.map((_, i) => {
          const p = prev?.targets[i];
          if (manual.has(`${c.key}:${i}`) && p !== undefined && (p === null || isAlive(p))) return p;
          return a?.targets?.[i] ?? null;
        }),
      };
    }
    setOrders(next);
    setOrdersRound(pending!.round);
    if (selected && !next[selected]) setSelected(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [planning, pending]);

  // Aim lines while orders are given.
  useEffect(() => {
    const v = view.current;
    if (!v) return;
    if (!planning) {
      v.setAim([]);
      return;
    }
    const lines = Object.entries(orders).flatMap(([key, o]) => {
      const c = byKey.get(key)!;
      if (o.evade) return [];
      return o.targets.flatMap((t, i) => (t ? [{ from: key, to: t, weapon: c.guns[i]!.part, bright: selected === null || selected === key }] : []));
    });
    v.setAim(lines);
  }, [orders, planning, selected, byKey]);

  useEffect(() => view.current?.setSelected(selected ?? inspect), [selected, inspect]);

  /** Set some of the player's orders by hand. */
  const setByHand = (key: string, o: Orders, touched: string[]) => {
    setOrders((all) => ({ ...all, [key]: o }));
    setManual((m) => new Set([...m, ...touched]));
  };
  const allGuns = (key: string) => byKey.get(key)!.guns.map((_, i) => `${key}:${i}`);
  const aimAll = (key: string, target: string) =>
    setByHand(key, { evade: false, targets: orders[key]!.targets.map(() => target) }, [...allGuns(key), `${key}:evade`]);

  const click = (key: string | null) => {
    if (key === null) {
      setSelected(null);
      setInspect(null);
      return;
    }
    const c = byKey.get(key)!;
    if (mine(c)) {
      setSelected(key === selected ? null : key);
      setInspect(null);
      return;
    }
    if (planning && selected && foes.has(c.empireId) && alive(c) && byKey.get(selected)!.guns.length > 0) {
      aimAll(selected, key);
      sound.play("select");
      return;
    }
    setInspect(key === inspect ? null : key);
  };
  const clickRef = useRef(click);
  clickRef.current = click;

  const fire = () => {
    if (!planning || !live) return;
    const out: RoundOrders = {};
    for (const [key, o] of Object.entries(orders)) out[key] = o.evade ? { evade: true } : { targets: o.targets };
    props.onOrders(out);
  };

  // Keys: Enter fires, Space skips the animation, Esc closes a replay.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) return;
      if (e.key === "Enter") {
        e.preventDefault();
        if (planning) fire();
        else if (over && live) props.onContinue();
      } else if (e.key === " ") {
        e.preventDefault();
        if (animating) view.current?.skip();
        else if (mode === "replay") setPlaying((p) => !p);
      } else if (e.key === "Escape" && mode === "replay") {
        props.onClose();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const jump = (round: number) => {
    view.current?.skip();
    setPlaying(false);
    setAnimating(false);
    const r = Math.max(0, Math.min(report.rounds.length, round));
    const s = battleStateAt(report, r);
    view.current?.setState(s.hp, s.shield);
    setShown(r);
  };

  const sides = useMemo(() => {
    const own = report.empires.filter((e) => e === PLAYER_ID || !foes.has(e));
    const theirs = report.empires.filter((e) => foes.has(e));
    return { own, theirs };
  }, [report, foes]);
  const total = (empires: string[]) => {
    const cs = report.combatants.filter((c) => empires.includes(c.empireId));
    const max = cs.reduce((n, c) => n + c.maxHp, 0);
    const now = cs.reduce((n, c) => n + (state.hp[c.key] ?? 0), 0);
    return { max, now };
  };

  const lastRound = shown > 0 ? report.rounds[shown - 1]! : null;
  const outcome = battleOutcome(report, state.hp);
  const stillFighting = over && report.rounds.length >= rules.maxRounds && outcome === "draw";

  return (
    <div className="battle-screen">
      <div className="battle-canvas" ref={box} />

      <header className="battle-top panel">
        {mode === "replay" && (
          <button onClick={props.onClose}>
            ← Back <kbd>Esc</kbd>
          </button>
        )}
        <div className="battle-title">
          <span className="muted tiny">Battle at</span>
          <strong>{system.name}</strong>
        </div>
        <SideBar game={game} empires={sides.own} {...total(sides.own)} />
        <span className="battle-vs">vs</span>
        <SideBar game={game} empires={sides.theirs} {...total(sides.theirs)} />
        <div className="battle-round">
          {over ? (
            <span className={`battle-outcome ${outcome}`}>{OUTCOME_TEXT[outcome]}</span>
          ) : (
            <>
              Round <strong>{Math.min(shown + (animating ? 1 : planning ? 1 : 0), rules.maxRounds) || 1}</strong>
              <span className="muted"> / {rules.maxRounds}</span>
            </>
          )}
        </div>
      </header>

      <aside className="battle-forces panel">
        <h3>Your forces</h3>
        <ul className="battle-units">
          {report.combatants
            .filter((c) => sides.own.includes(c.empireId))
            .map((c) => (
              <OwnUnit
                key={c.key}
                c={c}
                game={game}
                hp={state.hp[c.key] ?? 0}
                shield={state.shield[c.key] ?? 0}
                orders={planning && mine(c) ? orders[c.key] : undefined}
                selected={selected === c.key}
                enemies={report.combatants.filter((t) => foes.has(t.empireId) && alive(t))}
                shieldOf={(k) => state.shield[k] ?? 0}
                onSelect={() => click(c.key)}
                onChange={(o, touched) => setByHand(c.key, o, touched)}
              />
            ))}
        </ul>
        {planning && (
          <p className="muted tiny battle-hint">
            Select a ship, then click an enemy to aim all its guns there. Or set each gun below.
          </p>
        )}
      </aside>

      <aside className="battle-enemies panel">
        <h3>Enemy</h3>
        <ul className="battle-units">
          {report.combatants
            .filter((c) => foes.has(c.empireId))
            .map((c) => {
              const hp = state.hp[c.key] ?? 0;
              const down = hp <= 0;
              const aimed = Object.values(orders).reduce((n, o) => n + (o.evade ? 0 : o.targets.filter((t) => t === c.key).length), 0);
              return (
                <li key={c.key} className={`battle-unit enemy${down ? " down" : ""}${inspect === c.key ? " inspected" : ""}`}>
                  <button className="battle-unit-head" onClick={() => click(c.key)}>
                    <UnitHead c={c} game={game} hp={hp} shield={state.shield[c.key] ?? 0} />
                  </button>
                  <div className="muted tiny">
                    {c.guns.length > 0 ? c.guns.map((g) => g.name).join(", ") : "unarmed"}
                    {!down && lastRound?.evading.includes(c.key) ? " · evading" : ""}
                  </div>
                  {planning && !down && (
                    <div className="battle-aim-row">
                      {aimed > 0 && <span className="aimed tiny">{aimed} gun{aimed === 1 ? "" : "s"} aimed here</span>}
                      <button
                        className="small-button"
                        title="Every gun you have fires here this round"
                        onClick={() => {
                          setOrders((all) =>
                            Object.fromEntries(
                              Object.entries(all).map(([k, o]) => [k, o.evade ? o : { ...o, targets: o.targets.map(() => c.key) }]),
                            ),
                          );
                          setManual((m) => new Set([...m, ...Object.keys(orders).flatMap(allGuns)]));
                        }}
                      >
                        Focus fire
                      </button>
                    </div>
                  )}
                </li>
              );
            })}
        </ul>
        {lastRound && (
          <div className="battle-last">
            <h3>Round {shown}</h3>
            <RoundLog report={report} round={shown - 1} game={game} />
          </div>
        )}
      </aside>

      <footer className="battle-bar panel">
        {mode === "live" ? (
          over ? (
            <>
              <BattleResult report={report} game={game} hp={state.hp} stillFighting={stillFighting} />
              <button className="primary" onClick={props.onContinue} data-autofocus>
                Continue <kbd>Enter</kbd>
              </button>
            </>
          ) : animating ? (
            <>
              <span className="muted small">Round {shown + 1}…</span>
              <button onClick={() => view.current?.skip()}>
                Skip <kbd>Space</kbd>
              </button>
            </>
          ) : planning ? (
            <>
              <button className="primary battle-fire" onClick={fire} data-sfx="none">
                Fire <kbd>Enter</kbd>
              </button>
              <button
                onClick={() => {
                  setHurry(true);
                  props.onAutoResolve();
                }}
                title="Your captains fight the rest of the battle with their own tactics"
              >
                Auto-resolve
              </button>
            </>
          ) : (
            <span className="muted small">…</span>
          )
        ) : (
          <>
            <button onClick={() => jump(0)} title="Start">
              ⏮
            </button>
            <button onClick={() => jump(shown - 1)} title="Previous round">
              ◀
            </button>
            <button
              className="primary"
              onClick={() => {
                if (animating) {
                  view.current?.skip();
                  setPlaying(false);
                  return;
                }
                if (shown >= report.rounds.length) jump(0);
                setPlaying((p) => !p);
              }}
            >
              {playing ? "Pause" : shown >= report.rounds.length ? "Replay" : "Play"}
            </button>
            <button onClick={() => jump(shown + 1)} title="Next round">
              ▶
            </button>
            <button onClick={() => jump(report.rounds.length)} title="End">
              ⏭
            </button>
            <span className="muted small">
              {shown === 0 ? "Before the battle" : `Round ${shown} of ${report.rounds.length}`}
            </span>
            {over && <BattleResult report={report} game={game} hp={state.hp} stillFighting={stillFighting} />}
          </>
        )}
      </footer>
    </div>
  );
}

function SideBar({ game, empires, now, max }: { game: GameState; empires: string[]; now: number; max: number }) {
  return (
    <div className="battle-sidebar">
      <span className="small">
        {empires.map((e, i) => (
          <span key={e} style={{ color: hex(colorOf(game, e)) }}>
            {i > 0 ? " & " : ""}
            {empireName(game, e)}
          </span>
        ))}
      </span>
      <div className="bar">
        <div className="bar-fill" style={{ width: `${max > 0 ? (now / max) * 100 : 0}%`, background: hex(colorOf(game, empires[0] ?? "")) }} />
      </div>
    </div>
  );
}

function UnitHead({ c, game, hp, shield }: { c: Combatant; game: GameState; hp: number; shield: number }) {
  const down = hp <= 0;
  const p = c.maxHp > 0 ? hp / c.maxHp : 0;
  const [design, fleet] = c.name.split(" · ");
  return (
    <>
      <span className="battle-unit-glyph" style={{ color: hex(colorOf(game, c.empireId)) }}>
        {c.kind === "colony" ? "◉" : c.hull === "hull_large" ? "◆" : c.hull === "hull_medium" ? "▲" : "▸"}
      </span>
      <span className="battle-unit-name">
        {design}
        {fleet && <span className="muted tiny"> · {fleet}</span>}
      </span>
      <span className="muted tiny battle-unit-hp">
        {down ? (c.kind === "colony" ? "silenced" : "destroyed") : `${hp}/${c.maxHp}`}
        {!down && shield > 0 ? ` · ◈${shield}` : ""}
      </span>
      <div className="bar">
        <div className="bar-fill" style={{ width: `${p * 100}%`, background: p > 0.5 ? "#80ed99" : p > 0.2 ? "#ffd166" : "#ff6b6b" }} />
      </div>
    </>
  );
}

function OwnUnit(props: {
  c: Combatant;
  game: GameState;
  hp: number;
  shield: number;
  orders: Orders | undefined;
  selected: boolean;
  enemies: Combatant[];
  shieldOf(key: string): number;
  onSelect(): void;
  /** `touched` names what the player changed. */
  onChange(o: Orders, touched: string[]): void;
}) {
  const { c, game, hp, shield, orders, selected, enemies, shieldOf, onSelect, onChange } = props;
  const down = hp <= 0;
  return (
    <li className={`battle-unit own${down ? " down" : ""}${selected ? " selected" : ""}${orders?.evade ? " evading" : ""}`}>
      <button className="battle-unit-head" onClick={onSelect}>
        <UnitHead c={c} game={game} hp={hp} shield={shield} />
      </button>
      {!down && orders && (
        <div className="battle-orders">
          {c.guns.map((g, i) => {
            const t = orders.targets[i] ?? null;
            const target = enemies.find((e) => e.key === t);
            return (
              <label key={i} className={`battle-gun${orders.evade ? " idle" : ""}`}>
                <span className={`gun-dot ${g.part}`} />
                <span className="gun-name" title={`${g.damage} damage · ${pct(g.accuracy)} to hit${g.pierce ? ` · pierces ${g.pierce} shield` : ""}${g.drain ? ` · strips ${g.drain} shield a hit` : ""}`}>
                  {g.name}
                </span>
                <select
                  value={t ?? ""}
                  disabled={orders.evade}
                  onChange={(e) => {
                    const targets = [...orders.targets];
                    targets[i] = e.target.value === "" ? null : e.target.value;
                    onChange({ ...orders, targets }, [`${c.key}:${i}`]);
                  }}
                >
                  {enemies.map((e) => (
                    <option key={e.key} value={e.key}>
                      {e.name.split(" · ")[0]} · ≈{expectedDamage(g, shieldOf(e.key), false, CONTENT.combat).toFixed(1)}
                    </option>
                  ))}
                  <option value="">Hold fire</option>
                </select>
                {target && !orders.evade && (
                  <span className="muted tiny gun-odds">
                    {pct(hitChance(g, false, CONTENT.combat))} · {Math.max(CONTENT.combat.minDamage, g.damage - Math.max(0, shieldOf(target.key) - g.pierce))} dmg
                  </span>
                )}
              </label>
            );
          })}
          {c.kind === "ship" && (
            <label className="battle-evade" title={`Don't fire this round; enemy guns hit ${pct(CONTENT.combat.evadeFactor)} as often`}>
              <input type="checkbox" checked={orders.evade} onChange={(e) => onChange({ ...orders, evade: e.target.checked }, [`${c.key}:evade`])} />
              Evade
              <span className="muted tiny">hold fire, much harder to hit</span>
            </label>
          )}
        </div>
      )}
    </li>
  );
}

function RoundLog({ report, round, game }: { report: BattleReport; round: number; game: GameState }) {
  const r = report.rounds[round]!;
  const byKey = new Map(report.combatants.map((c) => [c.key, c]));
  const groups = new Map<string, { from: string; to: string; hits: number; shots: number; damage: number }>();
  for (const s of r.shots) {
    const k = `${s.from}>${s.to}`;
    const g = groups.get(k) ?? { from: s.from, to: s.to, hits: 0, shots: 0, damage: 0 };
    g.shots++;
    if (s.hit) g.hits++;
    g.damage += s.damage;
    groups.set(k, g);
  }
  const short = (key: string) => byKey.get(key)!.name.split(" · ")[0];
  return (
    <ul className="battle-log-list">
      {[...groups.values()].map((g, i) => (
        <li key={i}>
          <span style={{ color: hex(colorOf(game, byKey.get(g.from)!.empireId)) }}>{short(g.from)}</span>
          <span className="muted"> → </span>
          {short(g.to)}
          <span className="muted tiny">
            {" "}
            {g.hits}/{g.shots} hit · {g.damage} dmg
          </span>
        </li>
      ))}
      {r.evading.length > 0 && <li className="muted tiny">Evading: {r.evading.map(short).join(", ")}</li>}
    </ul>
  );
}

function BattleResult({
  report,
  game,
  hp,
  stillFighting,
}: {
  report: BattleReport;
  game: GameState;
  hp: Readonly<Record<string, number>>;
  stillFighting: boolean;
}) {
  const lost = (empireId: string) =>
    report.combatants.filter((c) => c.empireId === empireId && c.kind === "ship" && (hp[c.key] ?? 0) <= 0).length;
  return (
    <span className="battle-result small">
      {report.empires
        .map((e) => {
          const n = lost(e);
          return `${empireName(game, e)} lost ${n} ship${n === 1 ? "" : "s"}`;
        })
        .join(" · ")}
      {stillFighting ? " · the fighting goes on next cycle" : ""}
    </span>
  );
}
