import { CONTENT } from "@game/content";
import { describe, expect, it } from "vitest";
import { attitude, findRelation, stanceBetween, tradeBonus } from "../src/diplomacy/relations";
import { colonyYield } from "../src/colony/yield";
import { visibleSystems } from "../src/ships/explore";
import type { GameState } from "../src/state";
import { type TurnEvent, applyOrders, resolveTurn } from "../src/turn";
import type { Command } from "../src/commands";
import { empire, gameWith, picket, relate, troopers } from "./helpers";

const rules = CONTENT.diplomacy;
const plain = () => gameWith({ a: "lithari", b: "quorra", c: "myrrhid" });

function turn(s: GameState, orders: Record<string, Command[]> = {}) {
  return resolveTurn(
    s,
    Object.entries(orders).map(([empireId, commands]) => ({ empireId, commands })),
  );
}

const rejected = (s: GameState, empireId: string, command: Command) =>
  applyOrders(s, [{ empireId, commands: [command] }]).events.find((e) => e.type === "CommandRejected");

describe("contact", () => {
  it("happens when one empire sees the other, and starts neutral", () => {
    const s = plain();
    expect(stanceBetween(s, "a", "b")).toBe("unmet");
    // B's scout sits in A's home system.
    s.fleets.find((f) => f.empireId === "b")!.systemId = empire(s, "a").homeSystemId;
    const r = turn(s);
    expect(stanceBetween(r.state, "a", "b")).toBe("neutral");
    expect(r.events).toContainEqual({ type: "Contact", empireId: "a", other: "b", stance: "neutral" });
    expect(r.events).toContainEqual({ type: "Contact", empireId: "b", other: "a", stance: "neutral" });
    expect(stanceBetween(r.state, "a", "c")).toBe("unmet");
  });

  it("doesn't mean war: armed neutrals share a system without a fight", () => {
    const s = plain();
    const home = empire(s, "a").homeSystemId;
    picket(s, "b", 3, home);
    const r = turn(s);
    expect(r.events.filter((e) => e.type === "Battle")).toEqual([]);
    expect(r.events.some((e) => e.type === "FleetBlockaded")).toBe(false);
  });
});

describe("war", () => {
  it("is declared by command, and then the two sides fight", () => {
    const s = plain();
    relate(s, "a", "b", "neutral");
    const home = empire(s, "a").homeSystemId;
    picket(s, "b", 2, home);
    picket(s, "a", 2, home);
    const r = turn(s, { a: [{ type: "DeclareWar", on: "b" }] });
    expect(stanceBetween(r.state, "a", "b")).toBe("war");
    expect(r.events).toContainEqual({ type: "WarDeclared", empireId: "b", by: "a", against: "b", broke: null });
    expect(r.events.some((e) => e.type === "Battle")).toBe(true);
  });

  it("costs standing with the victim and everyone else when it breaks a peace", () => {
    const s = plain();
    relate(s, "a", "b", "peace");
    relate(s, "a", "c", "neutral");
    const r = applyOrders(s, [{ empireId: "a", commands: [{ type: "DeclareWar", on: "b" }] }]);
    expect(attitude(r.state, "b", "a")).toBe(rules.attitude.betrayed);
    expect(attitude(r.state, "c", "a")).toBe(rules.attitude.witnessBetrayal);
    expect(attitude(r.state, "a", "b")).toBe(0);
    expect(r.events).toContainEqual({ type: "WarDeclared", empireId: "a", by: "a", against: "b", broke: "peace" });
  });

  it("is needed to invade, and can't be declared on strangers or twice", () => {
    const s = plain();
    const target = empire(s, "b");
    const landers = troopers(s, "a", 4, target.homeSystemId);
    const invade: Command = { type: "Invade", fleetId: landers.id, planetId: target.homePlanetId };
    expect(rejected(s, "a", { type: "DeclareWar", on: "b" })).toMatchObject({ reason: "you haven't met them" });
    relate(s, "a", "b", "neutral");
    expect(rejected(s, "a", invade)).toMatchObject({ reason: "you're not at war with them" });
    relate(s, "a", "b", "war");
    expect(rejected(s, "a", invade)).toBeUndefined();
    expect(rejected(s, "a", { type: "DeclareWar", on: "b" })).toMatchObject({ reason: "you're already at war" });
  });
});

describe("treaties", () => {
  it("are offered for influence and accepted the turn after", () => {
    let s = plain();
    relate(s, "a", "b", "war");
    empire(s, "a").stockpile.influence = 100;
    let r = turn(s, { a: [{ type: "ProposeTreaty", to: "b", treaty: "peace" }] });
    expect(empire(r.state, "a").stockpile.influence).toBeLessThanOrEqual(100 - rules.treatyCost.peace + 10);
    expect(r.events).toContainEqual({ type: "ProposalReceived", empireId: "b", from: "a", treaty: "peace" });
    s = r.state;
    r = turn(s, { b: [{ type: "AcceptProposal", from: "a", treaty: "peace" }] });
    expect(stanceBetween(r.state, "a", "b")).toBe("peace");
    expect(r.events).toContainEqual({ type: "TreatySigned", empireId: "a", other: "b", treaty: "peace" });
    expect(r.state.proposals).toEqual([]);
  });

  it("settle both offers when each side offered the other the same thing", () => {
    const s = plain();
    relate(s, "a", "b", "neutral");
    empire(s, "a").stockpile.influence = 100;
    empire(s, "b").stockpile.influence = 100;
    const offer = (to: string): Command => ({ type: "ProposeTreaty", to, treaty: "peace" });
    let r = turn(s, { a: [offer("b")], b: [offer("a")] });
    expect(r.state.proposals).toHaveLength(2);
    r = turn(r.state, { a: [{ type: "AcceptProposal", from: "b", treaty: "peace" }] });
    expect(r.state.proposals).toEqual([]);
    expect(findRelation(r.state, "a", "b")!.since).toBe(r.state.turn - 1);
  });

  it("can't be accepted in the turn they're made, and lapse if not taken up", () => {
    const s = plain();
    relate(s, "a", "b", "neutral");
    empire(s, "a").stockpile.influence = 100;
    const offered = applyOrders(s, [{ empireId: "a", commands: [{ type: "ProposeTreaty", to: "b", treaty: "peace" }] }]).state;
    expect(rejected(offered, "b", { type: "AcceptProposal", from: "a", treaty: "peace" })).toMatchObject({
      reason: "the offer arrives at the end of the cycle",
    });
    let r = turn(s, { a: [{ type: "ProposeTreaty", to: "b", treaty: "peace" }] });
    r = turn(r.state);
    expect(r.events).toContainEqual({ type: "ProposalExpired", empireId: "a", to: "b", treaty: "peace" });
    expect(r.state.proposals).toEqual([]);
  });

  it("need influence, contact, and peace before trade, research or alliance", () => {
    const s = plain();
    expect(rejected(s, "a", { type: "ProposeTreaty", to: "b", treaty: "peace" })).toMatchObject({ reason: "you haven't met them" });
    relate(s, "a", "b", "neutral");
    expect(rejected(s, "a", { type: "ProposeTreaty", to: "b", treaty: "peace" })).toMatchObject({ reason: /influence/ });
    empire(s, "a").stockpile.influence = 500;
    for (const treaty of ["trade", "research", "alliance"] as const) {
      expect(rejected(s, "a", { type: "ProposeTreaty", to: "b", treaty })).toMatchObject({ reason: "you need a peace treaty first" });
    }
    relate(s, "a", "b", "peace");
    expect(rejected(s, "a", { type: "ProposeTreaty", to: "b", treaty: "trade" })).toBeUndefined();
    expect(rejected(s, "a", { type: "ProposeTreaty", to: "b", treaty: "peace" })).toMatchObject({ reason: /already in force/ });
  });

  it("trade adds industry at every colony; research shares the partner's research", () => {
    const s = plain();
    relate(s, "a", "b", "peace");
    const r = findRelation(s, "a", "b")!;
    r.trade = true;
    r.research = true;
    expect(tradeBonus(s, "a")).toBe(rules.tradeIndustry);
    const home = s.colonies.find((c) => c.planetId === empire(s, "a").homePlanetId)!;
    home.queue = [{ kind: "building", building: "nanoforge", tile: home.tiles.findIndex((t) => t.building === null && t.terrain === "plain") }];
    const y = colonyYield(home);
    const after = turn(s).state;
    const progress = after.colonies.find((c) => c.planetId === home.planetId)!.progress;
    expect(progress).toBe(y.total.industry + Math.floor((y.total.industry * rules.tradeIndustry) / 100));
    const bResearch = colonyYield(s.colonies.find((c) => c.planetId === empire(s, "b").homePlanetId)!).total.research;
    const aResearch = colonyYield(home).total.research;
    expect(empire(after, "a").stockpile.research).toBe(aResearch + Math.floor((bResearch * rules.researchShare) / 100));
  });

  it("end when cancelled, and an alliance shares what each side sees", () => {
    const s = plain();
    relate(s, "a", "b", "alliance");
    expect(visibleSystems(s, "a").has(empire(s, "b").homeSystemId)).toBe(true);
    const r = turn(s, { b: [{ type: "CancelTreaty", with: "a", treaty: "alliance" }] });
    expect(stanceBetween(r.state, "a", "b")).toBe("peace");
    expect(r.events).toContainEqual({ type: "TreatyCancelled", empireId: "a", by: "b", other: "b", treaty: "alliance" });
    expect(visibleSystems(r.state, "a").has(empire(s, "b").homeSystemId)).toBe(false);
  });
});

describe("attitude", () => {
  it("warms with gifts and treaties, cools at war, and drifts back to zero", () => {
    let s = plain();
    relate(s, "a", "b", "peace");
    empire(s, "a").stockpile.influence = 100;
    let r = turn(s, { a: [{ type: "GiftInfluence", to: "b", amount: 50 }] });
    expect(r.events).toContainEqual({ type: "GiftReceived", empireId: "b", from: "a", amount: 50 });
    const warmed = attitude(r.state, "b", "a");
    expect(warmed).toBe(50 / rules.attitude.influencePerPoint + rules.attitude.treaty);
    s = r.state;
    findRelation(s, "a", "b")!.stance = "war";
    r = turn(s);
    expect(attitude(r.state, "b", "a")).toBe(warmed + rules.attitude.war);
    findRelation(r.state, "a", "b")!.stance = "neutral";
    const r2 = turn(r.state);
    expect(attitude(r2.state, "b", "a")).toBe(warmed + rules.attitude.war - rules.attitude.drift);
  });

  it("drops when attacked or invaded", () => {
    const s = plain();
    relate(s, "a", "b", "war");
    const home = empire(s, "b").homeSystemId;
    picket(s, "a", 4, home);
    const r = turn(s);
    const events: TurnEvent[] = r.events;
    expect(events.some((e) => e.type === "Battle")).toBe(true);
    expect(attitude(r.state, "b", "a")).toBe(rules.attitude.war + rules.attitude.attacked);
  });
});
