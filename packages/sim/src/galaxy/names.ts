import type { Rng } from "../rng";

const SYLLABLES = [
  "ka", "ri", "on", "vel", "tha", "mor", "zen", "qua", "lis", "dra",
  "eth", "nor", "sul", "va", "bri", "tor", "ix", "pel", "cor", "yu",
  "an", "re", "sho", "mi", "gal", "dun", "ter", "oss", "phi", "lo",
  "ar", "ne", "sev", "ul", "cai", "rho", "tes", "vin", "ob", "ela",
] as const;

function capitalize(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/** Generates unique, pronounceable star names from a syllable table. */
export class NameGenerator {
  private readonly used = new Set<string>();

  constructor(private readonly rng: Rng) {}

  next(): string {
    for (let attempt = 0; attempt < 100; attempt++) {
      const count = this.rng.chance(0.7) ? 2 : 3;
      let name = "";
      for (let i = 0; i < count; i++) name += this.rng.pick(SYLLABLES);
      name = capitalize(name);
      if (!this.used.has(name)) {
        this.used.add(name);
        return name;
      }
    }
    // Practically unreachable with 40 syllables, but never loop forever.
    let n = 2;
    const base = capitalize(this.rng.pick(SYLLABLES) + this.rng.pick(SYLLABLES));
    while (this.used.has(`${base} ${n}`)) n++;
    const name = `${base} ${n}`;
    this.used.add(name);
    return name;
  }
}

const ROMAN: readonly (readonly [number, string])[] = [
  [10, "X"], [9, "IX"], [5, "V"], [4, "IV"], [1, "I"],
];

export function toRoman(n: number): string {
  let out = "";
  for (const [value, numeral] of ROMAN) {
    while (n >= value) {
      out += numeral;
      n -= value;
    }
  }
  return out;
}
