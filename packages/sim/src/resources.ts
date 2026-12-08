import { RESOURCE_IDS, type ResourceDelta, type ResourceId } from "@game/content";

/** A full bundle of the four outputs. */
export type Resources = Record<ResourceId, number>;

export const RESOURCE_KEYS = RESOURCE_IDS;

export function zeroResources(): Resources {
  return { food: 0, industry: 0, research: 0, influence: 0 };
}

/** a += b (b may be sparse). */
export function addInto(a: Resources, b: ResourceDelta | Resources): Resources {
  for (const k of RESOURCE_KEYS) a[k] += b[k] ?? 0;
  return a;
}

export function sum(...parts: (ResourceDelta | Resources)[]): Resources {
  const out = zeroResources();
  for (const p of parts) addInto(out, p);
  return out;
}
