import { CONTENT } from "@game/content";
import { hopDistances, laneAdjacency } from "../galaxy/graph";
import type { SystemId } from "../galaxy/types";
import { visibleSystems } from "../ships/explore";
import type { GameState } from "../state";
import type { Phase } from "../turn";
import { addRelation, adjustAttitude, findRelation, firstContact, hasTreaty } from "./relations";
import type { Relation } from "./types";

/** Where an empire can be seen: its colonies' systems and the systems its fleets sit in. */
function presence(state: GameState, empireId: string): Set<SystemId> {
  const out = new Set<SystemId>();
  for (const c of state.colonies) if (c.empireId === empireId) out.add(state.galaxy.planets[c.planetId]!.systemId);
  for (const f of state.fleets) if (f.empireId === empireId && f.progress === 0) out.add(f.systemId);
  return out;
}

/** Systems within `range` jumps of any of these. */
function near(adj: number[][], systems: Iterable<SystemId>, range: number): Set<SystemId> {
  const out = new Set<SystemId>();
  for (const s of systems) {
    const d = hopDistances(adj, s);
    d.forEach((h, i) => {
      if (h >= 0 && h <= range) out.add(i);
    });
  }
  return out;
}

/**
 * Diplomacy: empires that catch sight of each other, or chart a system the
 * other has settled, make contact; treaties pay
 * out; attitudes move with borders, treaties, war and what happened this turn;
 * and offers nobody took up lapse.
 */
export const diplomacyPhase: Phase = (draft, ctx) => {
  const rules = CONTENT.diplomacy;
  const active = draft.empires.filter((e) => !e.eliminated);

  // First contact: catching sight of each other, or charting a system where the other has a colony.
  const seen = new Map(active.map((e) => [e.id, visibleSystems(draft, e.id)]));
  for (const e of ctx.events) if (e.type === "SystemExplored") seen.get(e.empireId)?.add(e.systemId);
  const where = new Map(active.map((e) => [e.id, presence(draft, e.id)]));
  for (let i = 0; i < active.length; i++) {
    for (let j = i + 1; j < active.length; j++) {
      const x = active[i]!;
      const y = active[j]!;
      if (findRelation(draft, x.id, y.id)) continue;
      const sees = (a: string, b: string) => [...where.get(b)!].some((s) => seen.get(a)!.has(s));
      if (!sees(x.id, y.id) && !sees(y.id, x.id)) continue;
      const r = firstContact(draft, x, y);
      addRelation(draft, r);
      ctx.events.push({ type: "Contact", empireId: x.id, other: y.id, stance: r.stance });
      ctx.events.push({ type: "Contact", empireId: y.id, other: x.id, stance: r.stance });
    }
  }

  // What happened this turn: who fought whom, who took whose colonies.
  const fought = new Set<string>();
  const captured = new Map<string, number>();
  for (const e of ctx.events) {
    if (e.type === "Battle") {
      for (const a of e.report.empires) for (const b of e.report.empires) if (a !== b) fought.add(`${a}>${b}`);
    } else if (e.type === "Invasion" && e.success && e.empireId === e.defender) {
      const key = `${e.defender}>${e.attacker}`;
      captured.set(key, (captured.get(key) ?? 0) + 1);
    }
  }

  // Attitudes.
  const adj = laneAdjacency(draft.galaxy);
  const own = new Map(active.map((e) => [e.id, presence({ ...draft, fleets: [] }, e.id)]));
  const border = new Map(active.map((e) => [e.id, near(adj, own.get(e.id)!, rules.attitude.borderRange)]));
  const isActive = new Set(active.map((e) => e.id));
  for (const r of draft.relations) {
    if (!isActive.has(r.a) || !isActive.has(r.b)) continue;
    updateAttitude(r, r.a, r.b);
    updateAttitude(r, r.b, r.a);
  }
  function updateAttitude(r: Relation, from: string, to: string) {
    const a = rules.attitude;
    let delta = 0;
    if ([...own.get(to)!].some((s) => border.get(from)!.has(s))) delta += a.border;
    const treaties = (["peace", "trade", "research", "alliance"] as const).filter((t) => hasTreaty(r, t)).length;
    delta += treaties * a.treaty;
    if (r.stance === "war") delta += a.war;
    let events = 0;
    if (fought.has(`${from}>${to}`)) events += a.attacked;
    events += (captured.get(`${from}>${to}`) ?? 0) * a.captured;
    const i = r.a === from ? 0 : 1;
    if (delta === 0 && events === 0) {
      const v = r.attitude[i];
      r.attitude[i] = v > 0 ? Math.max(0, v - a.drift) : Math.min(0, v + a.drift);
    } else {
      adjustAttitude(r, from, delta + events);
    }
  }

  // Research sharing: each partner gets a share of the other's research this turn.
  const income = new Map<string, number>();
  for (const c of draft.colonies) {
    const y = ctx.colonyYields.get(c.planetId);
    if (y) income.set(c.empireId, (income.get(c.empireId) ?? 0) + y.total.research);
  }
  for (const r of draft.relations) {
    if (!r.research || !isActive.has(r.a) || !isActive.has(r.b)) continue;
    for (const [to, from] of [
      [r.a, r.b],
      [r.b, r.a],
    ] as const) {
      const gain = Math.floor(((income.get(from) ?? 0) * rules.researchShare) / 100);
      draft.empires.find((e) => e.id === to)!.stockpile.research += gain;
    }
  }

  // Offers: ones made this turn reach their recipient; older ones lapse.
  const keep = [];
  for (const p of draft.proposals) {
    if (p.turn < draft.turn || !isActive.has(p.from) || !isActive.has(p.to)) {
      ctx.events.push({ type: "ProposalExpired", empireId: p.from, to: p.to, treaty: p.treaty });
    } else {
      ctx.events.push({ type: "ProposalReceived", empireId: p.to, from: p.from, treaty: p.treaty });
      keep.push(p);
    }
  }
  draft.proposals = keep;
};
