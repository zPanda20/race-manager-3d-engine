import type { InSeason, MarketConfig, MarketDecision, MarketNews, MarketState, RejectedDecision, RoundReport } from './types.ts';
export interface RoundStep {
    state: MarketState;
    news: MarketNews[];
    /** Decisions that weren't possible, and why. */
    rejected: RejectedDecision[];
}
export declare const newInSeason: (previous: string[][]) => InSeason;
/** The limits in a season of this many rounds. */
export declare function seasonLimits(rounds: number): {
    /** How many rounds a driver is judged on. */
    judged: number;
    /** Nobody is replaced before this round has been raced. */
    from: number;
    /** The last round after which anybody is. */
    to: number;
    /** Warning and final chance are one step. */
    short: boolean;
    /** Too few rounds for anything but injury cover. */
    closed: boolean;
};
/** After each round, with the choices players made since the last one. The AI makes the others. */
export declare function afterRound(state: MarketState, report: RoundReport, decisions: readonly MarketDecision[], config: MarketConfig): RoundStep;
