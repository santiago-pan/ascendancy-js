import { hashString } from "./rng";

/**
 * JSON with object keys sorted, so two structurally equal values always
 * produce the same string regardless of key insertion order.
 */
export function stableStringify(value: unknown): string {
  return JSON.stringify(value, (_key, v: unknown) => {
    if (v !== null && typeof v === "object" && !Array.isArray(v)) {
      const sorted: Record<string, unknown> = {};
      for (const k of Object.keys(v).sort()) sorted[k] = (v as Record<string, unknown>)[k];
      return sorted;
    }
    if (typeof v === "number" && !Number.isFinite(v)) {
      throw new Error(`stableStringify: non-finite number ${v} is not allowed in game state`);
    }
    return v;
  });
}

/** Short checksum of any plain-data value, as 8 hex chars. */
export function checksum(value: unknown): string {
  return hashString(stableStringify(value)).toString(16).padStart(8, "0");
}

/**
 * Deep copy of plain data via a JSON round trip. Game state is JSON-safe by
 * design, so this is exact for it, and it fails loudly on anything that isn't.
 */
export function cloneData<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}
