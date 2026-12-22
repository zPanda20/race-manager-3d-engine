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
export declare function createRng(seed: number): Rng;
/** Deterministic hash of two numbers to [0, 1). For per-position variation. */
export declare function hash2(x: number, y: number): number;
