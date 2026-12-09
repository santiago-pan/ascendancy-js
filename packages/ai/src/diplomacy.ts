import { CONTENT, TREATY_IDS, type TreatyId } from "@game/content";
import {
  type EmpireId,
  attitude,
  contacts,
  findEmpire,
  findRelation,
  hasTreaty,
  keystoneSites,
  stanceBetween,
} from "@game/sim";
import { type Ai, issue, knownForeignColonies, myColonies, myFleets, systemOf, visibleForeignFleets } from "./context";
import { fleetKind } from "./fleets";
import { addColony, addFleet, emptyForce, strength } from "./military";

/** Empires raising a keystone gate, which everyone knows about. */
const ascending = (ai: Ai) => new Set(keystoneSites(ai.state).map((s) => s.empireId));

/** How this empire feels about another, coloured by its personality's trust, and by fear of a keystone. */
function feeling(ai: Ai, other: EmpireId): number {
  const threat = ascending(ai).has(other) ? CONTENT.ai.diplomacy.ascensionThreat : 0;
  return attitude(ai.state, ai.empire.id, other) + ai.personality.trust + threat;
}

/**
 * Our army against what we know of theirs (their colonies' defences and any
 * fleets we can see). Above 1 we'd expect to win; Infinity when we've seen no
 * guns of theirs at all.
 */
function balance(ai: Ai, other: EmpireId): number {
  const ours = emptyForce();
  for (const f of myFleets(ai)) if (fleetKind(ai, f) === "army") addFleet(ours, ai.empire, f);
  const theirs = emptyForce();
  for (const c of knownForeignColonies(ai)) if (c.empireId === other) addColony(theirs, c);
  const owner = findEmpire(ai.state, other)!;
  for (const f of visibleForeignFleets(ai)) if (f.empireId === other) addFleet(theirs, owner, f);
  if (ours.guns.length === 0) return 0;
  if (theirs.guns.length === 0) return Infinity;
  return strength(ours, theirs) / Math.max(1, strength(theirs, ours));
}

/** Whether any colony of theirs we know of is within reach of ours. */
function withinReach(ai: Ai, other: EmpireId): boolean {
  const reach = CONTENT.ai.diplomacy.warReach;
  const theirs = knownForeignColonies(ai).filter((c) => c.empireId === other).map((c) => systemOf(ai, c));
  return myColonies(ai).some((c) => {
    const hops = ai.hops(systemOf(ai, c));
    return theirs.some((s) => hops[s]! >= 0 && hops[s]! <= reach);
  });
}

const pending = (ai: Ai, from: EmpireId, to: EmpireId, treaty: TreatyId) =>
  ai.state.proposals.some((p) => p.from === from && p.to === to && p.treaty === treaty);

/**
 * Answer offers, end treaties with empires it has come to dislike, go to war
 * when it feels badly enough and is strong enough, and make at most one offer
 * a turn. Runs before the military plan, so a war declared here is fought this turn.
 */
export function planDiplomacy(ai: Ai): void {
  const rules = CONTENT.ai.diplomacy;
  const me = ai.empire.id;
  const others = contacts(ai.state, me)
    .filter((id) => !findEmpire(ai.state, id)?.eliminated)
    .sort();
  const notes: string[] = [];
  const balances = new Map(others.map((id) => [id, balance(ai, id)]));
  const threats = ascending(ai);
  // No peace with an empire raising a keystone gate, however the war goes: it would only declare war again next turn.
  const wantsPeace = (id: EmpireId) =>
    !threats.has(id) &&
    (balances.get(id)! < rules.sueForPeace || (!withinReach(ai, id) && feeling(ai, id) >= rules.accept.peace));

  // Offers made to us in earlier turns. When both sides offered the same, the lower id accepts.
  for (const p of [...ai.state.proposals].filter((x) => x.to === me && x.turn < ai.state.turn)) {
    if (me > p.from && pending(ai, me, p.from, p.treaty)) continue;
    const at = stanceBetween(ai.state, me, p.from);
    const ok =
      p.treaty === "peace" && at === "war" ? wantsPeace(p.from) : feeling(ai, p.from) >= rules.accept[p.treaty];
    if (ok && issue(ai, { type: "AcceptProposal", from: p.from, treaty: p.treaty })) notes.push(`accept ${p.treaty} ${p.from}`);
  }

  // Treaties with those it has come to dislike.
  for (const id of others) {
    if (feeling(ai, id) >= rules.cancel) continue;
    const r = findRelation(ai.state, me, id);
    for (const treaty of ["alliance", "research", "trade"] as const) {
      if (hasTreaty(r, treaty) && issue(ai, { type: "CancelTreaty", with: id, treaty })) notes.push(`cancel ${treaty} ${id}`);
    }
  }

  // War: one at a time, against someone it dislikes, can reach and can beat; and always against a keystone.
  const wars = others.filter((id) => stanceBetween(ai.state, me, id) === "war");
  for (const id of others) {
    if (!threats.has(id) || stanceBetween(ai.state, me, id) === "war" || !withinReach(ai, id)) continue;
    if (issue(ai, { type: "DeclareWar", on: id })) {
      notes.push(`war ${id} (keystone)`);
      wars.push(id);
    }
  }
  if (wars.length === 0) {
    const target = others
      .filter((id) => {
        const stance = stanceBetween(ai.state, me, id);
        const since = findRelation(ai.state, me, id)!.since;
        const limit =
          stance === "neutral"
            ? rules.declareWar
            : stance === "peace" && ai.state.turn - since >= rules.truce
              ? rules.breakPeace
              : -Infinity;
        const margin = ai.personality.aggression * (stance === "peace" ? 1.5 : 1);
        return feeling(ai, id) < limit && balances.get(id)! >= margin && withinReach(ai, id);
      })
      .sort((a, b) => feeling(ai, a) - feeling(ai, b) || a.localeCompare(b))[0];
    if (target && issue(ai, { type: "DeclareWar", on: target })) notes.push(`war ${target}`);
  }

  // One offer a turn: peace with an enemy it can't beat, then peace, trade, research and alliance with friends.
  const offers: { to: EmpireId; treaty: TreatyId; priority: number }[] = [];
  for (const id of others) {
    const stance = stanceBetween(ai.state, me, id);
    const r = findRelation(ai.state, me, id);
    const feel = feeling(ai, id);
    if (stance === "war") {
      if (wantsPeace(id)) offers.push({ to: id, treaty: "peace", priority: 0 });
      continue;
    }
    for (const [i, treaty] of TREATY_IDS.entries()) {
      if (hasTreaty(r, treaty) || feel < rules.propose[treaty]) continue;
      if (treaty !== "peace" && stance === "neutral") continue;
      offers.push({ to: id, treaty, priority: 1 + i });
    }
  }
  offers.sort((a, b) => a.priority - b.priority || feeling(ai, b.to) - feeling(ai, a.to) || a.to.localeCompare(b.to));
  for (const o of offers) {
    if (pending(ai, me, o.to, o.treaty) || pending(ai, o.to, me, o.treaty)) continue;
    if (ai.empire.stockpile.influence < CONTENT.diplomacy.treatyCost[o.treaty]) break;
    if (issue(ai, { type: "ProposeTreaty", to: o.to, treaty: o.treaty })) {
      notes.push(`offer ${o.treaty} ${o.to}`);
      break;
    }
  }
  if (notes.length > 0) ai.notes.diplomacy = notes;
}
