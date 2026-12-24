/** What drivers and teams think of each other. */
import { namedRandom } from './random.ts';
import type { ContractStatus, Manufacturer, MarketConfig, MarketDriver, MarketState, MarketTeam, Offer } from './types.ts';

export const clamp = (v: number, min = 0, max = 1) => Math.max(min, Math.min(max, v));
const byId = (a: { id: string }, b: { id: string }) => (a.id < b.id ? -1 : 1);

/** Looked up once for each step of the off-season. */
export class View {
  readonly drivers: Map<string, MarketDriver>;
  readonly teams: Map<string, MarketTeam>;
  /** Driver id to 0 (the worst of all) to 1 (the best). Ratings differ between games, places don't. */
  private readonly places = new Map<string, number>();
  /** Team id to 0 to 1, by where it finished in its own championship. */
  private readonly results = new Map<string, number>();
  private readonly teamPlaces = new Map<string, number>();
  private readonly wealth = new Map<string, number>();
  private readonly rankings = new Map<string, MarketDriver[]>();
  private readonly seatTeams: Map<string, MarketTeam>;
  private readonly carLevels: Map<string, number>;
  private readonly state: MarketState;
  /** Team id to those who raced for it last season and haven't retired. */
  private readonly lastDrivers = new Map<string, string[]>();
  /** The highest price a manufacturer asks. */
  readonly dearest: number;
  readonly config: MarketConfig;

  constructor(state: MarketState, config: MarketConfig) {
    this.state = state;
    this.config = config;
    this.drivers = new Map(state.drivers.map((d) => [d.id, d]));
    this.teams = new Map(state.teams.map((t) => [t.id, t]));
    this.seatTeams = new Map(state.teams.flatMap((t) => t.seats.map((s) => [s.id, t] as const)));
    this.carLevels = new Map(state.manufacturers.map((m) => [m.id, m.carLevel / 100]));
    const place = (i: number, n: number) => (n > 1 ? 1 - i / (n - 1) : 1);
    [...state.drivers].sort((a, b) => b.overall - a.overall || byId(a, b)).forEach((d, i, all) => this.places.set(d.id, place(i, all.length)));
    for (const table of state.standings) table.forEach((id, i) => this.results.set(id, place(i, table.length)));
    [...state.teams].sort((a, b) => this.appeal(b) - this.appeal(a) || byId(a, b)).forEach((t, i, all) => this.teamPlaces.set(t.id, place(i, all.length)));
    // Teams with the same money are equally rich.
    for (const t of state.teams) this.wealth.set(t.id, place(state.teams.filter((x) => x.money > t.money).length, state.teams.length));
    for (const [driver, seat] of Object.entries(state.offSeason?.from ?? {})) {
      const team = this.seatTeams.get(seat)!.id;
      if (this.drivers.has(driver)) this.lastDrivers.set(team, [...(this.lastDrivers.get(team) ?? []), driver]);
    }
    this.dearest = Math.max(...state.manufacturers.map((m) => m.price));
  }

  place(driver: string): number {
    return this.places.get(driver)!;
  }

  /** How good a team is to race for, 0 to 1. */
  appeal(team: MarketTeam): number {
    const result = this.results.get(team.id)!;
    return this.config.effects.pace ? (this.carLevels.get(team.manufacturer)! + result) / 2 : result;
  }

  /** From 0, the least attractive team of all, to 1. */
  teamPlace(team: string): number {
    return this.teamPlaces.get(team)!;
  }

  /** Where a team finished in its championship, from 0 (last) to 1. */
  result(team: string): number {
    return this.results.get(team)!;
  }

  /** How far a team finished below what its car and drivers should have done, 0 to 1. */
  shortfall(team: MarketTeam): number {
    const drivers = this.lastDrivers.get(team.id) ?? [];
    if (!drivers.length) return 0;
    const strength = drivers.reduce((sum, id) => sum + this.place(id), 0) / drivers.length;
    const car = this.carLevels.get(this.state.offSeason?.swapped[team.id] ?? team.manufacturer)!;
    return clamp((this.config.effects.pace ? (strength + car) / 2 : strength) - this.result(team.id));
  }

  /** How rich a team is among all teams, 0 to 1. */
  wealthPlace(team: string): number {
    return this.wealth.get(team)!;
  }

  /** How much a manufacturer wants a team as its customer: results first, then money. */
  standing(team: MarketTeam): number {
    return 0.7 * this.results.get(team.id)! + 0.3 * this.wealth.get(team.id)!;
  }

  teamOf(seat: string): MarketTeam {
    return this.seatTeams.get(seat)!;
  }

  /** A small difference of opinion, from -1 to 1, the same all through one off-season. */
  taste(who: string, about: string, phase = 'drivers'): number {
    return namedRandom(this.state.seed, this.state.season, `${phase}/${who}/${about}`) * 2 - 1;
  }

  /** What a driver is worth to a team, about 0 to 1. */
  worth(team: MarketTeam, driver: MarketDriver): number {
    const age = driver.age < 25 ? 0.03 : driver.age > 34 ? -0.02 * (driver.age - 34) : 0;
    const backing = Math.min(0.1, (0.2 * driver.backing) / this.config.salary.max);
    return this.place(driver.id) + age + backing + 0.04 * this.taste(team.id, driver.id);
  }

  /** Every driver, the one worth most to this team first. */
  ranking(team: MarketTeam): readonly MarketDriver[] {
    let list = this.rankings.get(team.id);
    if (!list) {
      const worth = new Map([...this.drivers.values()].map((d) => [d, this.worth(team, d)]));
      list = [...worth.keys()].sort((a, b) => worth.get(b)! - worth.get(a)! || byId(a, b));
      this.rankings.set(team.id, list);
    }
    return list;
  }
}

/** What a driver at this place among all drivers (0 the worst, 1 the best) usually earns. */
export function usualSalary(place: number, { salary }: MarketConfig): number {
  return salary.min + (salary.max - salary.min) * place * place * place;
}

const STATUS_SCORE: Record<ContractStatus, number> = { lead: 1, equal: 0.6, support: 0.1 };

/** How much a driver likes an offer, 0 to 1. `from`: the team they raced for, if any. */
export function offerScore(view: View, driver: MarketDriver, team: MarketTeam, offer: Pick<Offer, 'salary' | 'status'>, from: string | null): number {
  const w = view.config.weights;
  // The more ambitious, the more the car counts and the less loyalty does.
  const moved = (w.loyalty * driver.ambition) / 100;
  return (
    (w.car + moved) * view.appeal(team) +
    w.status * STATUS_SCORE[offer.status] +
    w.salary * clamp(offer.salary / (2 * usualSalary(view.place(driver.id), view.config))) +
    (w.loyalty - moved) * (team.id === from ? driver.loyalty / 100 : 0) +
    w.brand * ((driver.brandTies[team.manufacturer] ?? 0) / 100) +
    w.home * (team.region === driver.region ? 1 : 0)
  );
}

/** The least a driver says yes to. Good drivers want more, and everybody wants less as the bidding goes on. */
export function leastScore(view: View, driver: string, bidRound: number): number {
  return 0.24 + 0.24 * view.place(driver) - 0.03 * (bidRound - 1);
}

/** Seasons together after which brand history counts in full. */
const LONG_HISTORY = 5;

/** How much a customer team likes a manufacturer, about 0 to 1. */
export function makerScore(view: View, team: MarketTeam, maker: Manufacturer): number {
  const { effects, deals } = view.config;
  const w = deals.weights;
  const car = effects.pace ? w.car : 0;
  // Money matters most to those who have the least.
  const price = w.price * (1.5 - view.wealthPlace(team.id));
  const score = car * (maker.carLevel / 100) + price * (view.dearest > 0 ? 1 - maker.price / view.dearest : 1) + w.support * (maker.support / 100) + w.history * clamp((team.brandHistory[maker.id] ?? 0) / LONG_HISTORY);
  // Out of reach: only when nobody else has a place.
  const tooDear = maker.price > team.money && maker.id !== team.manufacturer ? 1 : 0;
  return score / (car + w.price + w.support + w.history) + 0.05 * view.taste(team.id, maker.id, 'manufacturers') - tooDear;
}
