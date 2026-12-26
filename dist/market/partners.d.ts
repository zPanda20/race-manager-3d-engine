/** Oil partners: what each type does, what it pays, and which one a team wants. */
import type { View } from './taste.ts';
import type { MarketConfig, MarketDecision, MarketState, MarketTeam, OilPartner, OilType, RejectReason } from './types.ts';
interface OilEffect {
    /** Multiplies pace, fuel use and the chance of an engine failure. */
    pace: number;
    fuelBurn: number;
    engineRisk: number;
    /** Multiplies what the brand pays. */
    cash: number;
}
/** Every type is a trade-off: good at one thing or fairly good at two, never the best at everything. */
export declare const OIL_TYPES: Record<OilType, OilEffect>;
/** What a partner pays a team in a season. */
export declare const oilCash: (partner: OilPartner, team: MarketTeam) => number;
/** Everything about the partners and tyres that doesn't suit this series. An empty list: nothing. */
export declare function partnerProblems(state: MarketState, { effects, tyres }: MarketConfig): string[];
/** Teams whose oil deal has ended. */
export declare const withoutOil: (s: MarketState) => MarketTeam[];
/** Why a player's choice isn't possible, or null. */
export declare function partnerProblem(s: MarketState, d: Extract<MarketDecision, {
    type: 'partner';
}>, config: MarketConfig): RejectReason | null;
/**
 * The partner a team wants. Poor teams look at the money, title contenders at pace, and teams that finished
 * well below what they should have at reliability.
 */
export declare function bestPartner(s: MarketState, view: View, team: MarketTeam): OilPartner;
export {};
