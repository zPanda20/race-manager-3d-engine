import type { MarketConfig, MarketDecision, MarketNews, MarketState, RejectedDecision } from './types.ts';
export interface OffSeasonStep {
    state: MarketState;
    news: MarketNews[];
    /** Decisions that weren't possible, and why. The AI decided those. */
    rejected: RejectedDecision[];
}
/** Close the season: contracts end, drivers get a year older and the teams get their prize money. */
export declare function startOffSeason(state: MarketState, config: MarketConfig): MarketState;
/** The next step. Every choice that isn't among the decisions is made by the AI. */
export declare function stepOffSeason(state: MarketState, decisions: readonly MarketDecision[], config: MarketConfig): OffSeasonStep;
