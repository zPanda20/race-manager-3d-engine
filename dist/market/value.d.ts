/** What drivers and teams think of each other. Nothing here is random: see taste.ts for the off-season's. */
import type { MarketConfig, MarketDriver, MarketState, MarketTeam, Offer } from './types.ts';
export declare const clamp: (v: number, min?: number, max?: number) => number;
/** Looked up once for each step of the off-season, and once for each round. */
export declare class Ranks {
    readonly drivers: Map<string, MarketDriver>;
    readonly teams: Map<string, MarketTeam>;
    /** Driver id to 0 (the worst of all) to 1 (the best). Ratings differ between games, places don't. */
    private readonly places;
    /** Team id to 0 to 1, by where it finished in its own championship. */
    private readonly results;
    private readonly teamPlaces;
    private readonly wealth;
    private readonly rankings;
    private readonly seatTeams;
    private readonly carLevels;
    protected readonly state: MarketState;
    /** Team id to those who raced for it last season and haven't retired. */
    private readonly lastDrivers;
    /** The highest price a manufacturer asks. */
    readonly dearest: number;
    readonly config: MarketConfig;
    /** `standings`: how the last season ended. */
    constructor(state: MarketState, config: MarketConfig, standings?: string[][]);
    place(driver: string): number;
    /** How good a team is to race for, 0 to 1. */
    appeal(team: MarketTeam): number;
    /** From 0, the least attractive team of all, to 1. */
    teamPlace(team: string): number;
    /** Where a team finished in its championship, from 0 (last) to 1. In a first season nobody has. */
    result(team: string): number;
    /** How far a team finished below what its car and drivers should have done, 0 to 1. */
    shortfall(team: MarketTeam): number;
    /** How rich a team is among all teams, 0 to 1. */
    wealthPlace(team: string): number;
    /** How much a manufacturer wants a team as its customer: results first, then money. */
    standing(team: MarketTeam): number;
    teamOf(seat: string): MarketTeam;
    /** What a driver is worth to a team, about 0 to 1. */
    worth(_team: MarketTeam, driver: MarketDriver): number;
    /** Every driver, the one worth most to this team first. */
    ranking(team: MarketTeam): readonly MarketDriver[];
}
/** What a driver at this place among all drivers (0 the worst, 1 the best) usually earns. */
export declare function usualSalary(place: number, { salary }: MarketConfig): number;
/** How much a driver likes an offer, 0 to 1. `from`: the team they raced for, if any. */
export declare function offerScore(view: Ranks, driver: MarketDriver, team: MarketTeam, offer: Pick<Offer, 'salary' | 'status'>, from: string | null): number;
/** The least a driver says yes to. Good drivers want more, and everybody wants less as the bidding goes on. */
export declare function leastScore(view: Ranks, driver: string, bidRound: number): number;
