/** What must always hold for a market. */
import type { MarketState } from './types.ts';
/** Everything that is wrong with a market while a season is on. An empty list: nothing. */
export declare function marketProblems(state: MarketState): string[];
