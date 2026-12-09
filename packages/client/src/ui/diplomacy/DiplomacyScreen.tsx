import { personalityFor } from "@game/ai";
import { CONTENT, TREATY_IDS, type TreatyId } from "@game/content";
import {
  type Command,
  type Empire,
  type GameState,
  type Relation,
  attitude,
  findRelation,
  hasTreaty,
  tradeBonus,
  validateCommand,
} from "@game/sim";
import { PLAYER_ID } from "../../game/player";
import { RESOURCE_STYLE, empireColor, hex } from "../../render/palette";
import { fmtCycle } from "../../game/calendar";

interface Props {
  game: GameState;
  onCommand(command: Command): void;
  onClose(): void;
}

const rules = CONTENT.diplomacy;

export const TREATY_NAME: Record<TreatyId, string> = {
  peace: "Peace",
  trade: "Trade",
  research: "Research sharing",
  alliance: "Alliance",
};

const TREATY_TEXT: Record<TreatyId, string> = {
  peace: "No fighting and no invasions between you.",
  trade: `+${rules.tradeIndustry}% industry at every colony, for both (up to +${rules.tradeCap}% in all).`,
  research: `Each side gains ${rules.researchShare}% of the other's research.`,
  alliance: "Peace, and each side sees what the other sees.",
};

const STANCE_TEXT = { neutral: "Neutral", war: "At war", peace: "At peace", alliance: "Allied" } as const;

/** How someone's attitude reads, from hostile to devoted. */
export function attitudeLabel(v: number): string {
  if (v <= -50) return "Hostile";
  if (v <= -15) return "Unfriendly";
  if (v < 15) return "Indifferent";
  if (v < 50) return "Friendly";
  return "Devoted";
}

const GIFTS = [10, 25, 50];

/** Treaties, war and offers with every empire the player has met. */
export function DiplomacyScreen({ game, onCommand, onClose }: Props) {
  const me = game.empires.find((e) => e.id === PLAYER_ID)!;
  const species = CONTENT.species[me.species]!;
  const others = game.empires.filter((e) => e.id !== PLAYER_ID);
  const incoming = game.proposals.filter((p) => p.to === PLAYER_ID);
  const outgoing = game.proposals.filter((p) => p.from === PLAYER_ID);
  const name = (id: string) => game.empires.find((e) => e.id === id)?.name ?? id;

  return (
    <div className="overlay-screen">
      <header className="colony-header panel">
        <button onClick={onClose}>
          ← Back <kbd>Esc</kbd>
        </button>
        <div className="brand">Diplomacy</div>
        <div className="colony-stats">
          <div className="stat wide" title={species.description}>
            <span className="muted small">Your species</span>
            <strong>{species.name}</strong>
            <span className="muted tiny">{species.abilityText}</span>
          </div>
          <div className="stat">
            <span className="small" style={{ color: RESOURCE_STYLE.influence.color }}>
              Influence
            </span>
            <strong>{me.stockpile.influence}</strong>
          </div>
          <div className="stat">
            <span className="small" style={{ color: RESOURCE_STYLE.industry.color }}>
              Trade
            </span>
            <strong>+{tradeBonus(game, PLAYER_ID)}%</strong>
          </div>
        </div>
      </header>

      <div className="colony-body">
        <div className="panel diplo-offers">
          <h3>Offers to you</h3>
          {incoming.length === 0 ? (
            <p className="muted small">None. Other empires' offers arrive at the end of a cycle and stand for one cycle.</p>
          ) : (
            <ul>
              {incoming.map((p) => {
                const accept: Command = { type: "AcceptProposal", from: p.from, treaty: p.treaty };
                const check = validateCommand(game, PLAYER_ID, accept);
                return (
                  <li key={`${p.from}-${p.treaty}`}>
                    <div>
                      <strong>{name(p.from)}</strong> offers <strong>{TREATY_NAME[p.treaty]}</strong>
                    </div>
                    <div className="muted tiny">{TREATY_TEXT[p.treaty]}</div>
                    <button
                      className="primary"
                      disabled={!check.ok}
                      title={check.ok ? "Accept now" : check.reason}
                      onClick={() => onCommand(accept)}
                    >
                      Accept
                    </button>
                    <span className="muted tiny"> lapses if not taken up this cycle</span>
                  </li>
                );
              })}
            </ul>
          )}
          <h3>Your offers</h3>
          {outgoing.length === 0 ? (
            <p className="muted small">None waiting.</p>
          ) : (
            <ul>
              {outgoing.map((p) => (
                <li key={`${p.to}-${p.treaty}`} className="muted small">
                  {TREATY_NAME[p.treaty]} to {name(p.to)} ·{" "}
                  {p.turn >= game.turn ? "sent at the end of the cycle" : "awaiting their answer"}
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="panel diplo-empires">
          {others.map((e) => (
            <EmpireCard key={e.id} game={game} empire={e} onCommand={onCommand} />
          ))}
        </div>
      </div>
    </div>
  );
}

function EmpireCard({ game, empire, onCommand }: { game: GameState; empire: Empire; onCommand(c: Command): void }) {
  const index = game.empires.indexOf(empire);
  const r = findRelation(game, PLAYER_ID, empire.id);
  const header = (
    <div className="diplo-name">
      <span className="swatch" style={{ background: hex(empireColor(index)) }} />
      <strong>{empire.name}</strong>
      {empire.eliminated && <span className="muted"> · eliminated</span>}
    </div>
  );
  if (!r) {
    return (
      <section className="diplo-card unmet">
        {header}
        <p className="muted small">Not yet met. Contact comes when either of you sees the other's ships or worlds.</p>
      </section>
    );
  }
  const species = CONTENT.species[empire.species]!;
  const persona = CONTENT.ai.personalities[personalityFor(game, empire.id)]!;
  const feel = attitude(game, empire.id, PLAYER_ID);
  return (
    <section className={`diplo-card ${r.stance}`}>
      {header}
      <div className="muted small" title={species.description}>
        {species.name} · {persona.name} — {species.abilityText}
      </div>
      {!empire.eliminated && (
        <>
          <div className="diplo-row">
            <span className={`stance-badge ${r.stance}`}>{STANCE_TEXT[r.stance]}</span>
            <span className="muted tiny">since {fmtCycle(r.since)}</span>
            <AttitudeBar value={feel} />
          </div>
          <div className="diplo-row">
            {TREATY_IDS.map((t) => (
              <span key={t} className={`treaty-chip ${hasTreaty(r, t) ? "on" : ""}`} title={TREATY_TEXT[t]}>
                {TREATY_NAME[t]}
              </span>
            ))}
          </div>
          <Actions game={game} empire={empire} relation={r} onCommand={onCommand} />
        </>
      )}
    </section>
  );
}

function AttitudeBar({ value }: { value: number }) {
  const limit = rules.attitude.limit;
  const pct = (Math.abs(value) / limit) * 50;
  return (
    <span className="attitude" title={`Their attitude towards you: ${value} (from -${limit} to ${limit})`}>
      <span className="attitude-bar">
        <span
          className={`attitude-fill ${value < 0 ? "neg" : "pos"}`}
          style={value < 0 ? { right: "50%", width: `${pct}%` } : { left: "50%", width: `${pct}%` }}
        />
      </span>
      <span className="small">
        {attitudeLabel(value)} <span className="muted">({value > 0 ? "+" : ""}{value})</span>
      </span>
    </span>
  );
}

function Actions({
  game,
  empire,
  relation,
  onCommand,
}: {
  game: GameState;
  empire: Empire;
  relation: Relation;
  onCommand(c: Command): void;
}) {
  const button = (command: Command, label: string, className = "", hint = "") => {
    const check = validateCommand(game, PLAYER_ID, command);
    return (
      <button
        key={label}
        className={className}
        disabled={!check.ok}
        title={check.ok ? hint : check.reason}
        onClick={() => onCommand(command)}
      >
        {label}
      </button>
    );
  };
  const offered = (treaty: TreatyId) =>
    game.proposals.some((p) => p.from === PLAYER_ID && p.to === empire.id && p.treaty === treaty);
  const theirs = (treaty: TreatyId) =>
    game.proposals.some((p) => p.from === empire.id && p.to === PLAYER_ID && p.treaty === treaty);
  const atPeace = hasTreaty(relation, "peace");

  return (
    <div className="diplo-actions">
      <div>
        {TREATY_IDS.filter((t) => !hasTreaty(relation, t)).map((t) =>
          theirs(t)
            ? button({ type: "AcceptProposal", from: empire.id, treaty: t }, `Accept ${TREATY_NAME[t].toLowerCase()}`, "primary")
            : offered(t)
              ? (
                  <span key={t} className="muted small offered">
                    {TREATY_NAME[t]} offered
                  </span>
                )
              : button(
                  { type: "ProposeTreaty", to: empire.id, treaty: t },
                  `Offer ${TREATY_NAME[t].toLowerCase()} (${rules.treatyCost[t]})`,
                  "",
                  `${TREATY_TEXT[t]} Costs ${rules.treatyCost[t]} influence; they answer next cycle.`,
                ),
        )}
      </div>
      <div>
        {(["trade", "research", "alliance"] as const)
          .filter((t) => hasTreaty(relation, t))
          .map((t) => button({ type: "CancelTreaty", with: empire.id, treaty: t }, `End ${TREATY_NAME[t].toLowerCase()}`))}
        {GIFTS.map((amount) =>
          button(
            { type: "GiftInfluence", to: empire.id, amount },
            `Gift ${amount}`,
            "",
            `Give ${amount} influence: their attitude rises by ${Math.floor(amount / rules.attitude.influencePerPoint)}.`,
          ),
        )}
        {relation.stance !== "war" &&
          button(
            { type: "DeclareWar", on: empire.id },
            "Declare war",
            "danger",
            atPeace
              ? "Breaking a peace makes them, and everyone else who knows you, think much less of you."
              : "Your fleets and theirs will fight wherever they meet.",
          )}
      </div>
    </div>
  );
}
