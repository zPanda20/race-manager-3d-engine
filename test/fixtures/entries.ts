import type { Entry, RaceSetup } from '../../src/index.ts';

/** Drivers of about the same ability, best first. */
export function field(n: number, calls: unknown = {}): Entry[] {
  return Array.from({ length: n }, (_, i) => ({
    driver: { id: `d${i}`, team: `t${i >> 1}`, name: `Driver ${i}`, code: `D${i}`, number: i + 1, ratings: { pace: 88 - i, racecraft: 75, aggression: 60 + (i % 4) * 8, consistency: 80 - (i % 3) * 5, starts: 75, gravel: 75, tarmac: 75, jumps: 75 } },
    calls,
  }));
}

export const pitSetup = (seed: number, laps = 5, cars = 10): RaceSetup => ({ seed, laps, entries: field(cars) });
