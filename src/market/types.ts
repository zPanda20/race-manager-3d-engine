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
  /** Last season of the deal. */
  manufacturerUntil: number;
  /** 0-1, with this manufacturer. */
  setupKnowledge: number;
  oil: { partner: string; until: number };
  tyre: string;
  money: number;
  region: string;
  /** 0-100. */
  boss: { patience: number; loyalty: number };
  seats: Seat[];
}

export type ContractStatus = 'lead' | 'equal' | 'support';

export interface Contract {
  driver: string;
  holder: { type: 'team' | 'manufacturer'; id: string };
  /** A factory driver's customer team. */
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
  price: number;
  /** 0-100, what customers get. */
  support: number;
  /** Teams, not cars. */
  customerSlots: number;
}

/** Why a driver moved. `signed`: chose the team's offer. `filled`: took a seat nobody else had by the end. */
export type MoveReason = 'signed' | 'filled' | 'released' | 'retired';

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

export type NewsType =
  | 'rumour'
  | 'warning'
  | 'final-chance'
  | 'saved-seat'
  | 'sacked'
  | 'signed'
  | 're-signed'
  | 'released'
  | 'retired'
  | 'poached'
  | 'injured'
  | 'returned'
  | 'manufacturer-swap'
  | 'factory-recall'
  | 'partner-signed';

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
}

/**
 * Where the off-season is. Each step does one of these:
 * - `retain`: teams make offers to their own drivers whose contracts ended
 * - `retain-answers`: those drivers say yes or no
 * - `bid`: teams make offers to free agents, one for each open seat
 * - `answers`: free agents take the best offer that is good enough. Back to `bid`, up to `bidRounds` times
 * - `fill`: every seat that is still open gets the best driver left, and the new season starts
 */
export type OffSeasonPhase = 'retain' | 'retain-answers' | 'bid' | 'answers' | 'fill';

export interface OffSeason {
  phase: OffSeasonPhase;
  /** Which round of bidding, from 1. */
  bidRound: number;
  /** The offers waiting for an answer. */
  offers: Offer[];
  /** The seat every driver had when the season ended. */
  from: Record<string, string>;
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
  contracts: Contract[];
  /** Team ids in finishing order, a list for each championship. The game fills it in when a season ends. */
  standings: string[][];
  /** null while a season is on. */
  offSeason: OffSeason | null;
  /** Every move there has ever been. */
  moves: Move[];
}

/** What a player decides. The game checks that they may speak for that team or driver. */
export type MarketDecision =
  /** `retain`: to the driver who had the seat. `bid`: to a free agent. */
  | ({ type: 'offer' } & Offer)
  /** `retain`: let the driver go. `bid`: no offer for this seat this round. */
  | { type: 'no-offer'; seat: string }
  /** `retain-answers` and `answers`. null: turn every offer down. */
  | { type: 'answer'; driver: string; seat: string | null };

export type RejectReason =
  | 'wrong-phase'
  | 'no-such-seat'
  | 'seat-taken'
  | 'already-decided'
  | 'no-such-driver'
  | 'driver-not-free'
  | 'not-their-driver'
  | 'bad-contract'
  | 'two-leads'
  | 'no-money'
  | 'no-such-offer';

export interface RejectedDecision {
  decision: MarketDecision;
  reason: RejectReason;
}

export interface MarketConfig {
  /** What the market changes in this series' races. Without pace, drivers don't look at the car, only at results. */
  effects: { pace: boolean; reliability: boolean };
  bidRounds: number;
  maxSeasons: number;
  /**
   * How much better than their least an offer from their own team must be, or a driver first hears what
   * others offer. Higher: more drivers change team.
   */
  restless: number;
  /** How much each thing counts when a driver looks at an offer. Together 1. */
  weights: { car: number; status: number; salary: number; loyalty: number; brand: number; home: number };
  /** What the worst and the best driver usually earn in a season, in credits. */
  salary: { min: number; max: number };
  /** Paid to a team for each of its seats, by where it finished in its championship. */
  prize: { first: number; last: number };
  /** Buying a driver out costs this many times their salary. */
  buyout: number;
}
