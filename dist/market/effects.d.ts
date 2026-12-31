import type { MarketConfig, MarketState } from './types.ts';
export interface EntryEffects {
    /** Multiplies pace. Always from 0.995 to 1.003. */
    pace: number;
    /** Multiplies the chance of an engine failure: `engineRisk` in the simulation's CarSetup. */
    engineRisk: number;
    /** Multiplies fuel use. */
    fuelBurn: number;
}
/** For the car of this seat and whoever drives it now. What the series switches off is exactly 1. */
export declare function entryEffects(state: MarketState, seatId: string, { effects }: MarketConfig): EntryEffects;
