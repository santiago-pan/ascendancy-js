import {
  type Command,
  type FleetId,
  type GameState,
  type PlanetId,
  type SystemId,
  canSettle,
  designStats,
  colonyDefense,
  findColony,
  fleetStats,
  garrison,
  inTransit,
  isStationary,
} from "@game/sim";
import { useEffect, useState } from "react";
import { colorOf, empireName, fleetEta, knownColonies, myFleets, player, routeTo, travelText } from "../game/knowledge";
import { PLAYER_ID } from "../game/player";
import { PLANET_COLORS, hex } from "../render/palette";

interface Props {
  game: GameState;
  fleetId: FleetId;
  /** The selected star, as a possible destination. */
  target: SystemId | null;
  onCommand(command: Command): void;
  onSelectFleet(id: FleetId | null): void;
  onSelectSystem(id: SystemId | null): void;
  onEnterSystem(id: SystemId): void;
}

export function FleetPanel({ game, fleetId, target, onCommand, onSelectFleet, onSelectSystem, onEnterSystem }: Props) {
  const me = player(game);
  const fleet = game.fleets.find((f) => f.id === fleetId);
  const [name, setName] = useState(fleet?.name ?? "");
  useEffect(() => setName(fleet?.name ?? ""), [fleet?.name, fleetId]);

  if (!fleet) {
    return (
      <aside className="side panel">
        <button className="close" onClick={() => onSelectFleet(null)} aria-label="Close">
          ×
        </button>
        <p className="muted">That fleet no longer exists.</p>
      </aside>
    );
  }

  const system = (id: SystemId) => game.galaxy.systems[id]!.name;
  const planetName = (id: PlanetId) => game.galaxy.planets[id]!.name;
  const stats = fleetStats(me, fleet);
  const destination = fleet.route.at(-1) ?? fleet.systemId;
  const eta = fleetEta(game, fleet);
  const plan = target !== null && target !== destination ? routeTo(game, fleet, target) : null;
  const stationary = isStationary(fleet);

  // Ships grouped by design.
  const groups = new Map<number, number[]>();
  for (const s of fleet.ships) groups.set(s.design, [...(groups.get(s.design) ?? []), s.id]);

  const settleable =
    stationary && stats.colonizers.length > 0
      ? game.galaxy.systems[fleet.systemId]!.planetIds.filter(
          (pid) => canSettle(game.galaxy.planets[pid]!, player(game)) && !findColony(game, pid),
        )
      : [];
  const targets =
    stationary && stats.troops > 0
      ? knownColonies(game).filter(
          (c) => c.empireId !== PLAYER_ID && game.galaxy.planets[c.planetId]!.systemId === fleet.systemId,
        )
      : [];
  // Only fleets at the same place in the system can join up.
  const mergeable = myFleets(game).filter(
    (f) =>
      f.id !== fleet.id && f.systemId === fleet.systemId && isStationary(f) && f.orbit === fleet.orbit && f.bound === fleet.bound,
  );
  // Planets in this system it could fly to.
  const nearby = stationary ? game.galaxy.systems[fleet.systemId]!.planetIds.filter((pid) => pid !== fleet.orbit) : [];
  const laneDrive = stats.speed > 0;

  const rename = () => {
    const n = name.trim();
    if (n && n !== fleet.name) onCommand({ type: "RenameFleet", fleetId: fleet.id, name: n });
    else setName(fleet.name);
  };

  return (
    <aside className="side panel fleet-panel">
      <button className="close" onClick={() => onSelectFleet(null)} aria-label="Close">
        ×
      </button>
      <input
        className="fleet-name"
        value={name}
        maxLength={40}
        onChange={(e) => setName(e.target.value)}
        onBlur={rename}
        onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
        aria-label="Fleet name"
      />
      <p className="fleet-status">
        {fleet.colonize !== null ? (
          fleet.bound === fleet.colonize ? (
            <>Flying to {planetName(fleet.colonize)} this cycle, to settle it the cycle after</>
          ) : (
            <>Settling {planetName(fleet.colonize)} at the end of the cycle</>
          )
        ) : fleet.invade !== null ? (
          <>
            {fleet.bound === fleet.invade ? "Flying to" : "Over"} {planetName(fleet.invade)}: landing troops at the end of the cycle
          </>
        ) : fleet.route.length === 0 ? (
          <>
            {fleet.bound !== null ? (
              <>Flying to {planetName(fleet.bound)}, in orbit by the end of the cycle</>
            ) : fleet.orbit !== null ? (
              <>In orbit of {planetName(fleet.orbit)}</>
            ) : (
              <>At the edge of the system</>
            )}{" "}
            in{" "}
            <button className="link" onClick={() => onSelectSystem(fleet.systemId)}>
              {system(fleet.systemId)}
            </button>
          </>
        ) : (
          <>
            {inTransit(fleet) ? `Between ${system(fleet.systemId)} and ${system(fleet.route[0]!)}` : `Leaving ${system(fleet.systemId)}`}
            <br />
            Bound for{" "}
            <button className="link" onClick={() => onSelectSystem(destination)}>
              {system(destination)}
            </button>{" "}
            <span className="muted">· {travelText(eta)}</span>
          </>
        )}
      </p>
      <p className="muted small">
        {laneDrive ? `Speed ${stats.speed} ly/cycle` : "No lane drive: stays in this system"}
        {stats.attack > 0 ? ` · attack ${stats.attack}` : ""}
        {stats.sensor > 0 ? ` · sensors ${stats.sensor} jump${stats.sensor > 1 ? "s" : ""}` : ""}
        {stats.troops > 0 ? ` · ${stats.troops} troops` : ""}
      </p>

      <h3>Ships</h3>
      <ul className="ship-list">
        {[...groups].map(([designId, ids]) => {
          const design = me.designs.find((d) => d.id === designId)!;
          const s = designStats(design);
          const damage = fleet.ships.filter((x) => ids.includes(x.id)).reduce((n, x) => n + x.damage, 0);
          const maxHp = s.hp * ids.length;
          return (
            <li key={designId}>
              <span>
                {ids.length > 1 ? `${ids.length}× ` : ""}
                {design.name}
              </span>
              <span className="muted small">
                {damage > 0 ? <span className="warn">hp {maxHp - damage}/{maxHp} · </span> : `hp ${maxHp} · `}
                {s.speed > 0 ? `${s.speed} ly/cycle` : "no lane drive"}
                {s.attack ? ` · atk ${s.attack}` : ""}
                {s.colonize ? " · colony pod" : ""}
                {s.sensor ? " · scanner" : ""}
                {s.troops ? ` · ${s.troops} troops` : ""}
              </span>
              {stationary && fleet.ships.length > 1 && (
                <button
                  className="small-button"
                  title="Move one of these into a new fleet"
                  onClick={() => onCommand({ type: "SplitFleet", fleetId: fleet.id, ships: [ids[0]!] })}
                >
                  Detach
                </button>
              )}
            </li>
          );
        })}
      </ul>

      <h3>Orders</h3>
      {!laneDrive ? (
        <p className="muted small">
          It can fly between this system's planets, but needs a lane drive to reach another star. Research Lane Drives and
          design a ship with one.
        </p>
      ) : plan ? (
        <button className="primary" onClick={() => onCommand({ type: "MoveFleet", fleetId: fleet.id, to: target! })}>
          Send to {system(target!)} · {travelText(plan.turns)}
          <span className="muted"> · {plan.route.length} jump{plan.route.length === 1 ? "" : "s"}</span>
        </button>
      ) : (
        <p className="muted small">Click a star to plot a course.</p>
      )}
      {fleet.route.length > (inTransit(fleet) ? 1 : 0) && (
        <button
          onClick={() =>
            onCommand({ type: "MoveFleet", fleetId: fleet.id, to: inTransit(fleet) ? fleet.route[0]! : fleet.systemId })
          }
        >
          {inTransit(fleet) ? `Stop at ${system(fleet.route[0]!)}` : "Stay here"}
        </button>
      )}

      {nearby.length > 0 && fleet.colonize === null && fleet.invade === null && (
        <div className="orbit-options">
          <span className="muted tiny">Fly to</span>
          {nearby.map((pid) => {
            const p = game.galaxy.planets[pid]!;
            const going = fleet.bound === pid;
            return (
              <button
                key={pid}
                className={`chip${going ? " active" : ""}`}
                title={going ? "Flying there this cycle" : `Fly to ${p.name} this cycle`}
                onClick={() => onCommand({ type: "MoveInSystem", fleetId: fleet.id, planetId: going ? (fleet.orbit ?? pid) : pid })}
              >
                <span className="planet-dot" style={{ background: hex(PLANET_COLORS[p.kind]) }} />
                {p.name}
              </button>
            );
          })}
        </div>
      )}
      {fleet.colonize !== null && (
        <button onClick={() => onCommand({ type: "MoveFleet", fleetId: fleet.id, to: fleet.systemId })}>Cancel settling</button>
      )}
      {fleet.colonize === null && settleable.length > 0 && (
        <div className="settle-options">
          {settleable.map((pid) => {
            const p = game.galaxy.planets[pid]!;
            return (
              <button key={pid} className="row" onClick={() => onCommand({ type: "Colonize", fleetId: fleet.id, planetId: pid })}>
                <span className="planet-dot" style={{ background: hex(PLANET_COLORS[p.kind]) }} />
                Settle {p.name}{" "}
                <span className="muted small">
                  · {p.size} {p.kind}
                  {fleet.orbit === pid ? "" : " · 2 cycles"}
                </span>
              </button>
            );
          })}
        </div>
      )}
      {fleet.invade !== null && (
        <button onClick={() => onCommand({ type: "MoveFleet", fleetId: fleet.id, to: fleet.systemId })}>Call off the landing</button>
      )}
      {fleet.invade === null &&
        targets.map((c) => {
          const d = colonyDefense(c);
          const g = garrison(c);
          return (
            <button
              key={c.planetId}
              className="row invade-option"
              onClick={() => onCommand({ type: "Invade", fleetId: fleet.id, planetId: c.planetId })}
            >
              <span style={{ color: hex(colorOf(game, c.empireId)) }}>Invade {game.galaxy.planets[c.planetId]!.name}</span>
              <span className="muted small">
                {stats.troops} troops vs {g} · {empireName(game, c.empireId)}
                {d.attack > 0 ? ` · guns ${d.attack} (silence them first)` : ""}
              </span>
            </button>
          );
        })}
      {stats.colonizers.length > 0 && stationary && settleable.length === 0 && fleet.colonize === null && (
        <p className="muted small">No free planet here to settle.</p>
      )}

      {stationary &&
        mergeable.map((f) => (
          <button key={f.id} onClick={() => onCommand({ type: "MergeFleets", fleetId: fleet.id, into: f.id })}>
            Merge into {f.name}
          </button>
        ))}

      <button className="secondary" onClick={() => onEnterSystem(fleet.systemId)}>
        View {system(fleet.systemId)}
      </button>
    </aside>
  );
}
