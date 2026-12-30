import type { View } from './taste.ts';
import type { Manufacturer, MarketConfig, MarketDecision, MarketState, MarketTeam, RejectReason } from './types.ts';
type Choice = Extract<MarketDecision, {
    type: 'manufacturer';
}>;
export interface Deal {
    team: MarketTeam;
    manufacturer: string;
    seasons: number;
}
/** Customer teams whose deal has ended. */
export declare const choosers: (s: MarketState) => MarketTeam[];
/** Why a player's choice isn't possible, or null. */
export declare function choiceProblem(s: MarketState, d: Choice, config: MarketConfig): RejectReason | null;
/**
 * Every team asks its favourite first. A manufacturer with too few places keeps the best teams that
 * ask, and the others ask their next one, until everybody has a deal. The order of asking makes no
 * difference to the result.
 */
export declare function agreeDeals(s: MarketState, view: View, choices: ReadonlyMap<string, Choice>, config: MarketConfig): Deal[];
/** How much a customer team likes a manufacturer, about 0 to 1. */
export declare function makerScore(view: View, team: MarketTeam, maker: Manufacturer): number;
export {};
