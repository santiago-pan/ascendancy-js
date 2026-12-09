import { CONTENT } from "@game/content";
import type { Colony } from "../colony/types";
import type { ShipDesign } from "../ships/types";
import type { Gun } from "./battle";

/** A ship design's guns, one per weapon part. */
export function designGuns(design: ShipDesign): Gun[] {
  const guns: Gun[] = [];
  for (const id of design.parts) {
    const p = CONTENT.parts[id];
    if (p?.category !== "weapon") continue;
    guns.push({
      part: id,
      name: p.name,
      damage: p.attack,
      accuracy: p.accuracy ?? CONTENT.combat.accuracy,
      pierce: p.pierce ?? 0,
      drain: p.drain ?? 0,
    });
  }
  return guns;
}

/** A colony's guns, one per armed defence building. */
export function colonyGuns(colony: Colony): Gun[] {
  const guns: Gun[] = [];
  for (const tile of colony.tiles) {
    const def = tile.building ? CONTENT.buildings[tile.building] : undefined;
    if (!def?.defense || def.defense.attack <= 0) continue;
    guns.push({
      part: tile.building!,
      name: def.name,
      damage: def.defense.attack,
      accuracy: CONTENT.combat.accuracy,
      pierce: 0,
      drain: 0,
    });
  }
  return guns;
}
