import type { MarketConfig } from './types.ts';

/** Starting values, to be tuned with `npm run market-check`. */
export const DEFAULT_MARKET: MarketConfig = {
  effects: { pace: true, reliability: true },
  bidRounds: 6,
  maxSeasons: 3,
  restless: 0.22,
  weights: { car: 0.3, status: 0.2, salary: 0.2, loyalty: 0.15, brand: 0.1, home: 0.05 },
  salary: { min: 1, max: 30 },
  prize: { first: 20, last: 6 },
  buyout: 2,
};
