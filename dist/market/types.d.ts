/** Everything the market knows, as plain JSON. Each game stores it its own way. */
export interface HelmetDesign {
    shell: string;
    band: string;
    top: string;
}
export interface MarketDriver {
    /** Their own, for good: it never has a team in it. */
    id: string;
    /** 0-100, worked out by the game from its own ratings. Only the order counts, not the scale. */
    overall: number;
    age: number;
    /** Where they are from. */
    region: string;
    /** 0-100. */
    loyalty: number;
    /** 0-100. */
    ambition: number;
    /** Manufacturer id to 0-100. */
    brandTies: Record<string, number>;
    /** Money they bring to their team each season, usually 0. */
    backing: number;
    /** Open-wheel games only. It goes with the driver. */
    helmet?: HelmetDesign;
    /** Injured. */
    outUntilRound?: number;
}
export interface Seat {
    /** For example "veyra-motorsport/1". The car's livery is tied to this, never to the driver. */
    id: string;
    /** null only during the off-season. */
    driver: string | null;
    /** Injury stand-in. */
    cover?: string;
}
export interface MarketTeam {
    id: string;
    kind: 'factory' | 'customer';
    manufacturer: string;
    /** Last season of the deal. It means nothing for a factory team, which never changes. */
    manufacturerUntil: number;
    /** 0-1, with this manufacturer. */
    setupKnowledge: number;
    /** Manufacturer id to how many seasons the team has raced with it. The market keeps count. */
    brandHistory: Record<string, number>;
    oil: {
        partner: string;
        until: number;
    };
    tyre: string;
    money: number;
    region: string;
    /** 0-100. */
    boss: {
        patience: number;
        loyalty: number;
    };
    seats: Seat[];
}
export type ContractStatus = 'lead' | 'equal' | 'support';
export interface Contract {
    driver: string;
    holder: {
        type: 'team' | 'manufacturer';
        id: string;
    };
    /** The team a manufacturer's driver races for: its factory team or a customer. */
    placedAt?: string;
    from: number;
    /** Last season. */
    until: number;
    salary: number;
    buyout: number;
    status: ContractStatus;
}
export interface Manufacturer {
    id: string;
    /** 0-100, for deciding, not a race multiplier. */
    carLevel: number;
    /** What a customer team pays each season. */
    price: number;
    /** 0-100, what customers get. */
    support: number;
    /** Teams, not cars. */
    customerSlots: number;
}
export type OilType = 'power' | 'efficiency' | 'endurance' | 'power-efficiency' | 'efficiency-endurance' | 'budget';
/** An oil brand. Each game brings its own list. */
export interface OilPartner {
    id: string;
    type: OilType;
    /** What it pays for each of a team's cars in a season, before its type changes that. */
    cash: number;
}
/** The only reasons for a change of driver during a season. Each is something that happened in the game. */
export type MidSeasonReason = 'results' | 'money' | 'injury' | 'fallout' | 'poached';
/**
 * Why a driver moved. `signed`: chose the team's offer. `filled`: took a seat nobody else had by the end.
 * `placed`: their manufacturer put them there. In `facts`, `recalledBy` is the manufacturer that lost
 * their old team as a customer.
 */
export type MoveReason = MidSeasonReason | 'signed' | 'placed' | 'filled' | 'released' | 'retired';
/** Kept for good. The broadcast writes its line from `reason` and `facts`, and never makes up its own. */
export interface Move {
    /** The first season it counts for. */
    season: number;
    /** null: off-season. */
    round: number | null;
    driver: string;
    from: string | null;
    to: string | null;
    reason: MoveReason;
    facts: Record<string, string | number>;
}
export type NewsType = 'rumour' | 'warning' | 'final-chance' | 'saved-seat' | 'sacked' | 'signed' | 're-signed' | 'placed' | 'released' | 'retired' | 'poached' | 'injured' | 'returned' | 'manufacturer-swap' | 'factory-recall' | 'partner-signed';
export interface MarketNews {
    id: string;
    season: number;
    round: number | null;
    type: NewsType;
    drivers: string[];
    teams: string[];
    facts: Record<string, string | number>;
    /** 0-100. */
    importance: number;
}
export interface Offer {
    seat: string;
    driver: string;
    salary: number;
    /** How many seasons, from 1. */
    seasons: number;
    status: ContractStatus;
    /** The manufacturer that makes the offer and pays the driver, for a seat at one of its customers. */
    factory?: string;
}
/**
 * Where the off-season is. Each step does one of these:
 * - `manufacturers`: customer teams whose deal ended choose a manufacturer
 * - `partners`: teams whose oil deal ended choose a partner, and everybody gets the series' tyres
 * - `place`: manufacturers find seats for their own drivers, and make offers to new ones
 * - `place-answers`: those drivers say yes or no
 * - `retain`: teams make offers to their own drivers whose contracts ended
 * - `retain-answers`: those drivers say yes or no
 * - `bid`: teams make offers to free agents, one for each open seat
 * - `answers`: free agents take the best offer that is good enough. Back to `bid`, up to `bidRounds` times
 * - `fill`: every seat that is still open gets the best driver left, and the new season starts
 */
export type OffSeasonPhase = 'manufacturers' | 'partners' | 'place' | 'place-answers' | 'retain' | 'retain-answers' | 'bid' | 'answers' | 'fill';
export interface OffSeason {
    phase: OffSeasonPhase;
    /** Which round of bidding, from 1. */
    bidRound: number;
    /** The offers waiting for an answer. */
    offers: Offer[];
    /** The seat every driver had when the season ended. */
    from: Record<string, string>;
    /** Factory drivers whose team changed manufacturer, and the manufacturer that called them back. */
    recalled: Record<string, string>;
    /** Teams that changed manufacturer, and the one they raced with. */
    swapped: Record<string, string>;
}
/** One race. With several championships there is one for each. */
export interface RaceReport {
    /** Everybody who raced, in finishing order. */
    results: {
        seat: string;
        driver: string;
        points: number;
        /** Out of the race: was it their own fault? */
        retired?: 'own-fault' | 'not-their-fault';
    }[];
    /** Every crash worth looking at: one driver and a barrier, or two drivers. `crashesFrom` makes them from the engine's events. */
    crashes: {
        drivers: string[];
        speed: number;
    }[];
    /** Orders that put this driver ahead of a teammate. */
    teamOrders?: {
        favoured: string;
        over: string;
    }[];
}
export interface RoundReport {
    /** From 1. */
    round: number;
    /** How many this season has. */
    rounds: number;
    races: RaceReport[];
}
/** How a driver did in one round. Places go from 0 (last) to 1. */
export interface Form {
    round: number;
    /** As in the results, from 1. */
    position: number;
    place: number;
    /** What the car should have done. */
    expected: number;
    /** The best teammate's place and position. null: they have none, or none whose race counts. */
    mate: {
        place: number;
        position: number;
    } | null;
    points: number;
    /** false: they retired and it wasn't their fault. */
    counts: boolean;
}
export type PressureReason = 'results' | 'money' | 'fallout';
export interface Pressure {
    reason: PressureReason;
    /** 1: rumour, 2: warning, 3: final chance. */
    step: number;
    /** It has been to a warning. */
    warned: boolean;
    /** The boss has already let them stay once. */
    spared: boolean;
}
/** What the market remembers during a season. */
export interface InSeason {
    /** How the last season ended. */
    previous: string[][];
    /** The last round each team raced. */
    rounds: Record<string, number>;
    /** By driver, the newest last. */
    form: Record<string, Form[]>;
    /** By team: the rounds in which teammates ran into each other, once for each time. */
    clashes: Record<string, number[]>;
    /** By driver: the round in which their status turned out to mean nothing. */
    broken: Record<string, number>;
    /** By driver: the round in which their backers left. */
    unbacked: Record<string, number>;
    /** By seat. */
    pressure: Record<string, Pressure>;
    /** Seat to the driver of another team who has been asked. */
    approaches: Record<string, string>;
    /** Drivers who joined a team during the season, and how many races they have had there. */
    newcomers: Record<string, number>;
}
export interface MarketState {
    version: 1;
    /** Every draw in the off-season follows from this. */
    seed: number;
    /** The season that is on, or that has just ended. */
    season: number;
    /**
     * Everyone who can race, with or without a team. The game may add drivers, and take off those who
     * retire, before it calls startOffSeason.
     */
    drivers: MarketDriver[];
    teams: MarketTeam[];
    manufacturers: Manufacturer[];
    oilPartners: OilPartner[];
    contracts: Contract[];
    /** Team ids in finishing order, a list for each championship. The game fills it in when a season ends. */
    standings: string[][];
    /** null during the off-season. null in a first season is fine: `afterRound` starts it. */
    inSeason: InSeason | null;
    /** null while a season is on. */
    offSeason: OffSeason | null;
    /** Every move there has ever been. */
    moves: Move[];
}
/** What a player decides. The game checks that they may speak for that team or driver. */
export type MarketDecision = 
/** `manufacturers`: this customer team's first choice. */
{
    type: 'manufacturer';
    team: string;
    manufacturer: string;
    seasons: number;
}
/** `partners`: this team's oil partner. */
 | {
    type: 'partner';
    team: string;
    partner: string;
    seasons: number;
}
/** `retain`: to the driver who had the seat. `bid`: to a free agent. */
 | ({
    type: 'offer';
} & Offer)
/** `place`: no factory driver in this seat. `retain`: let the driver go. `bid`: no offer for this seat this round. */
 | {
    type: 'no-offer';
    seat: string;
}
/** After a round: this driver takes the seat. Only while there is a reason to replace the one who has it. */
 | {
    type: 'replace';
    seat: string;
    driver: string;
}
/** After a round: ask a driver of another team in the same championship. They can come after the next round. */
 | {
    type: 'approach';
    seat: string;
    driver: string;
}
/** After a round: the driver stays, whatever has happened. */
 | {
    type: 'keep';
    seat: string;
}
/** After a round: this free agent stands in for the injured driver. */
 | {
    type: 'cover';
    seat: string;
    driver: string;
}
/** After a round: yes or no to the team that has asked. In the off-season: `place-answers`, `retain-answers` and `answers`. null: turn every offer down. */
 | {
    type: 'answer';
    driver: string;
    seat: string | null;
};
export type RejectReason = 'wrong-phase' | 'no-such-team' | 'factory-team' | 'deal-running' | 'no-such-manufacturer'
/** The manufacturer had enough better customers. The team got its next choice. */
 | 'no-place' | 'no-such-partner' | 'no-such-seat' | 'seat-taken' | 'already-decided' | 'no-such-driver' | 'driver-not-free' | 'not-their-driver' | 'bad-contract' | 'two-leads' | 'no-money' | 'no-such-offer'
/** Nothing has happened that would justify it. */
 | 'no-reason'
/** Too early or too late in the season. */
 | 'closed' | 'too-many-changes' | 'not-asked-before' | 'not-injured' | 'driver-says-no';
export interface RejectedDecision {
    decision: MarketDecision;
    reason: RejectReason;
}
export type TyreRule = {
    rule: 'single';
    supplier: string;
} | {
    rule: 'open';
    suppliers: string[];
};
/** Tuning for changes during a season. Places go from 0 (last) to 1. */
export interface MidSeasonConfig {
    /** How far behind their teammate and the car a driver has to be: with the least patient boss, and with the most. */
    behind: {
        min: number;
        max: number;
    };
    /** How much better a new driver has to be than the old one has been. */
    better: number;
    /** Bosses at least this loyal (0-100) let a driver stay once. */
    loyalBoss: number;
    /** Teammates have crashed into each other from this speed (m/s). */
    clashSpeed: number;
    injury: {
        /** From this speed (m/s) a crash rules a driver out for a round. Set it from the game's own races. */
        speed: number;
        /** And for another round for each time this much more (m/s), up to 4. */
        perRound: number;
    };
}
export interface MarketConfig {
    midSeason: MidSeasonConfig;
    /** What the market changes in this series' races. Without pace, drivers don't look at the car, only at results. */
    effects: {
        pace: boolean;
        reliability: boolean;
        fuel: boolean;
    };
    /** One supplier for everybody, or several that compete. Only 'single' works for now. */
    tyres: TyreRule;
    bidRounds: number;
    maxSeasons: number;
    /**
     * How much better than their least an offer from their own team must be, or a driver first hears what
     * others offer. Higher: more drivers change team.
     */
    restless: number;
    /** How much each thing counts when a driver looks at an offer. Together 1. */
    weights: {
        car: number;
        status: number;
        salary: number;
        loyalty: number;
        brand: number;
        home: number;
    };
    /** Customer teams and their manufacturers. */
    deals: {
        seasons: {
            min: number;
            max: number;
        };
        /** How much each thing counts when a team chooses. Together 1. Without pace, `car` doesn't count. */
        weights: {
            car: number;
            price: number;
            support: number;
            history: number;
        };
    };
    /** Oil deals: how long at most, and how much each thing counts when a team chooses. */
    oil: {
        maxSeasons: number;
        weights: {
            cash: number;
            pace: number;
            fuel: number;
            reliability: number;
        };
    };
    /** Drivers a manufacturer pays to race for its customers: how many each, and the most it pays one in a season. */
    factory: {
        drivers: number;
        salary: number;
    };
    /** What the worst and the best driver usually earn in a season, in credits. */
    salary: {
        min: number;
        max: number;
    };
    /** Paid to a team for each of its seats, by where it finished in its championship. */
    prize: {
        first: number;
        last: number;
    };
    /** Buying a driver out costs this many times their salary. */
    buyout: number;
}
