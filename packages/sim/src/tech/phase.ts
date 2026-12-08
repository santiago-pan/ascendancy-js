import type { Phase } from "../turn";
import { techCost } from "./cost";

/**
 * Research: each empire spends its research bank on the head of its queue,
 * learning as many techs as it can afford this turn. With an empty queue,
 * points simply bank for later.
 */
export const researchPhase: Phase = (draft, ctx) => {
  for (const empire of draft.empires) {
    if (empire.eliminated) continue;
    const r = empire.research;
    while (r.queue.length > 0) {
      const head = r.queue[0]!;
      const cost = techCost(draft, empire, head);
      if (empire.stockpile.research < cost) break;
      empire.stockpile.research -= cost;
      r.queue.shift();
      r.known.push(head);
      ctx.events.push({ type: "TechResearched", empireId: empire.id, tech: head });
    }
  }
};
