import type { MarketConfig } from './types.ts';

/** Starting values, to be tuned with `npm run market-check`. */
export const DEFAULT_MARKET: MarketConfig = {
  effects: { pace: true, reliability: true, fuel: true },
  tyres: { rule: 'single', supplier: 'control' },
  bidRounds: 6,
  maxSeasons: 3,
  restless: 0.22,
  weights: { car: 0.3, status: 0.2, salary: 0.2, loyalty: 0.15, brand: 0.1, home: 0.05 },
  deals: { seasons: { min: 2, max: 3 }, weights: { car: 0.45, price: 0.2, support: 0.28, history: 0.07 } },
  oil: { maxSeasons: 3, weights: { cash: 0.6, pace: 0.27, fuel: 0.24, reliability: 0.25 } },
  factory: { drivers: 1, salary: 12 },
  midSeason: { behind: { min: 0.1, max: 0.3 }, better: 0.05, loyalBoss: 70, clashSpeed: 3, injury: { speed: 30, perRound: 5 } },
  salary: { min: 1, max: 30 },
  prize: { first: 20, last: 7 },
  buyout: 2,
};
