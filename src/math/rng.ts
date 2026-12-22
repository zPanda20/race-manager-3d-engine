/**
 * Seeded random numbers. The simulation (and anything that must look the
 * same every time, like scenery) uses these, never Math.random.
 */

/** A stream of random numbers in [0, 1). `state` says where it has got to, for checksums. */
export interface Rng {
  (): number;
  state(): number;
}

/** mulberry32: small, fast, good enough for games. */
export function createRng(seed: number): Rng {
  let a = seed >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return Object.assign(next, { state: () => a });
}

/** Deterministic hash of two numbers to [0, 1). For per-position variation. */
export function hash2(x: number, y: number): number {
  let h = Math.imul((x * 73856093) | 0, 0x27d4eb2d) ^ Math.imul((y * 19349663) | 0, 0x165667b1);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
