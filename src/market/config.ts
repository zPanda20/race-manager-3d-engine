import type { MarketConfig } from './types.ts';

/** Starting values, to be tuned with `npm run market-check`. */
export const DEFAULT_MARKET: MarketConfig = {
  effects: { pace: true, reliability: true },
  bidRounds: 6,
  maxSeasons: 3,
  restless: 0.22,
  weights: { car: 0.3, status: 0.2, salary: 0.2, loyalty: 0.15, brand: 0.1, home: 0.05 },
  deals: { seasons: { min: 2, max: 3 }, weights: { car: 0.45, price: 0.2, support: 0.28, history: 0.07 } },
  factory: { drivers: 1, salary: 12 },
  salary: { min: 1, max: 30 },
  prize: { first: 22, last: 9 },
  buyout: 2,
};
