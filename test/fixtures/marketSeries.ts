/** Made-up series for the market: who is in them, how a season ends, and players who decide at random. */
import { createRng, type Rng } from '../../src/math/rng.ts';
import { DEFAULT_MARKET, entryEffects, type MarketConfig, type MarketDecision, type MarketDriver, type MarketState, type MarketTeam, type OilType } from '../../src/market.ts';

export interface SeriesShape {
  name: string;
  /** How many teams each championship has. */
  tables: number[];
  seats: number;
  spare: number;
  /** How many manufacturers there are, and how many of them have a factory team. */
  makers: number;
  factories: number;
  /** 'skill': 1 to 20 made into 0-100. 'rating': 0-100, close together. */
  ratings: 'skill' | 'rating';
  /** The types of its oil partners, one for each brand. */
  oil: OilType[];
  config: MarketConfig;
}

const ALL_TYPES: OilType[] = ['power', 'efficiency', 'endurance', 'power-efficiency', 'efficiency-endurance', 'budget'];

/** Without the car to look at, brand history has to count for more, or teams change too often. */
const EQUAL_CARS = { ...DEFAULT_MARKET.deals, weights: { car: 0, price: 0.32, support: 0.37, history: 0.31 } };

export const SHAPES: SeriesShape[] = [
  // Parc Fermé: 12 of its 27 teams race, and the other drivers are free agents.
  { name: 'open-wheel', tables: [12], seats: 2, spare: 38, makers: 5, factories: 3, ratings: 'skill', oil: [...ALL_TYPES, ...ALL_TYPES], config: { ...DEFAULT_MARKET, restless: 0.26 } },
  // RallyX: three regions of 24 teams with four cars, all equal.
  { name: 'rallycross', tables: [24, 24, 24], seats: 4, spare: 44, makers: 12, factories: 6, ratings: 'rating', oil: Array.from({ length: 12 }, (_, i) => (i % 2 ? 'budget' : 'endurance')), config: { ...DEFAULT_MARKET, restless: 0.19, deals: EQUAL_CARS, oil: { maxSeasons: 3, weights: { ...DEFAULT_MARKET.oil.weights, reliability: 0.3 } }, effects: { pace: false, reliability: true, fuel: false } } },
  { name: 'gt', tables: [15], seats: 2, spare: 10, makers: 6, factories: 4, ratings: 'rating', oil: [...ALL_TYPES, ...ALL_TYPES], config: DEFAULT_MARKET },
];

const REGIONS = ['north', 'south', 'east'];
const pick = <T>(rng: Rng, list: readonly T[]): T => list[Math.floor(rng() * list.length)]!;
const bell = (rng: Rng) => (rng() + rng() + rng()) / 3;

function makeDriver(id: string, rng: Rng, shape: SeriesShape, makers: string[], age: number): MarketDriver {
  const overall = shape.ratings === 'skill' ? 5 * (1 + Math.floor(bell(rng) * 20)) : Math.round(55 + 40 * bell(rng));
  return {
    id,
    overall,
    age,
    region: pick(rng, REGIONS),
    loyalty: Math.floor(rng() * 101),
    ambition: Math.floor(rng() * 101),
    brandTies: rng() < 0.4 ? { [pick(rng, makers)]: Math.floor(rng() * 101) } : {},
    backing: rng() < 0.1 ? Math.round(rng() * 10) : 0,
  };
}

export class MadeUpSeries {
  state: MarketState;
  readonly shape: SeriesShape;
  private readonly rng: Rng;
  private readonly makers: string[];
  private born = 0;

  constructor(shape: SeriesShape, seed: number) {
    this.shape = shape;
    this.rng = createRng(seed);
    const { rng } = this;
    this.makers = Array.from({ length: shape.makers }, (_, i) => `maker-${i + 1}`);
    const count = shape.tables.reduce((a, b) => a + b, 0);
    const drivers = Array.from({ length: count * shape.seats + shape.spare }, () => this.newDriver(18 + Math.floor(rng() * 20)));
    const teams: MarketTeam[] = [];
    // One or two places more than there are customer teams for.
    const slots = Math.ceil((count - shape.factories) / shape.makers) + 1;
    // Factory teams are spread over the championships. The others fill the places in turn.
    const every = Math.floor(count / shape.factories);
    let factories = 0;
    let customers = Math.floor(rng() * shape.makers);
    for (const [t, size] of shape.tables.entries())
      for (let i = 0; i < size; i++) {
        const id = `team-${t + 1}-${i + 1}`;
        const factory = teams.length % every === 0 && factories < shape.factories;
        const manufacturer = this.makers[factory ? factories++ : customers++ % shape.makers]!;
        teams.push({
          id,
          kind: factory ? 'factory' : 'customer',
          manufacturer,
          manufacturerUntil: 1 + Math.floor(rng() * 3),
          setupKnowledge: 1,
          brandHistory: { [manufacturer]: Math.floor(rng() * 8) },
          oil: { partner: `oil-${1 + Math.floor(rng() * shape.oil.length)}`, until: 1 + Math.floor(rng() * 3) },
          tyre: 'control',
          money: 20 + Math.floor(rng() * 40),
          region: REGIONS[t]!,
          boss: { patience: Math.floor(rng() * 101), loyalty: Math.floor(rng() * 101) },
          seats: Array.from({ length: shape.seats }, (_, k) => ({ id: `${id}/${k + 1}`, driver: drivers[teams.length * shape.seats + k]!.id })),
        });
      }
    this.state = {
      version: 1,
      seed,
      season: 1,
      drivers,
      teams,
      manufacturers: this.makers.map((id) => ({ id, carLevel: 40 + Math.floor(rng() * 61), price: 2 + Math.floor(rng() * 7), support: Math.floor(rng() * 101), customerSlots: slots })),
      oilPartners: shape.oil.map((type, i) => ({ id: `oil-${i + 1}`, type, cash: 2 + Math.round(rng() * 20) / 10 })),
      contracts: teams.flatMap((team) =>
        team.seats.map((seat) => ({
          driver: seat.driver!,
          ...(team.kind === 'factory' ? { holder: { type: 'manufacturer' as const, id: team.manufacturer }, placedAt: team.id } : { holder: { type: 'team' as const, id: team.id } }),
          from: 1, until: 1 + Math.floor(rng() * 3), salary: 5, buyout: 10, status: 'equal' as const,
        })),
      ),
      standings: [],
      offSeason: null,
      moves: [],
    };
  }

  private newDriver(age: number): MarketDriver {
    return makeDriver(`driver-${++this.born}`, this.rng, this.shape, this.makers, age);
  }

  /** Race the season: results from driver and car, with luck. Then the oldest retire and rookies come in. */
  finishSeason(): void {
    // A state is never changed once it has been handed out.
    const state = (this.state = JSON.parse(JSON.stringify(this.state)) as MarketState);
    const { rng, shape } = this;
    const drivers = new Map(state.drivers.map((d) => [d.id, d]));
    const cars = new Map(state.manufacturers.map((m) => [m.id, m.carLevel]));
    // One point of a driver's rating is worth about 0.08% of pace. Carrying fuel costs 1.5% of a race on
    // average, and a car breaks down in about 1 race in 180.
    const deals = (t: MarketTeam) => {
      const { pace, fuelBurn, engineRisk } = entryEffects(state, t.id, shape.config);
      return (pace - 1 + 0.015 * (1 - fuelBurn)) / 0.0008 - 0.55 * (engineRisk - 1);
    };
    const score = (t: MarketTeam) =>
      deals(t) +
      t.seats.reduce((sum, x) => sum + drivers.get(x.driver!)!.overall, 0) / t.seats.length + (shape.config.effects.pace ? 0.5 * cars.get(t.manufacturer)! : 0) + 20 * bell(rng);
    let at = 0;
    state.standings = shape.tables.map((size) => {
      const table = state.teams.slice(at, (at += size)).map((t) => ({ id: t.id, score: score(t) }));
      return table.sort((a, b) => b.score - a.score).map((t) => t.id);
    });
    for (const d of state.drivers) {
      const drift = d.age < 25 ? 2 : d.age > 34 ? -3 : 0;
      d.overall = Math.max(0, Math.min(100, d.overall + drift + Math.round((rng() - 0.5) * 6)));
    }
    for (const m of state.manufacturers) m.carLevel = Math.max(20, Math.min(100, m.carLevel + Math.round((rng() - 0.5) * 16)));
    const before = state.drivers.length;
    state.drivers = state.drivers.filter((d) => d.age < 36 || rng() > (d.age - 35) * 0.15);
    while (state.drivers.length < before) state.drivers.push(this.newDriver(18 + Math.floor(rng() * 4)));
  }

  /** What players might send: some of it sensible, some of it impossible. */
  randomDecisions(count: number): MarketDecision[] {
    const { rng, state } = this;
    const seats = [...state.teams.flatMap((t) => t.seats.map((x) => x.id)), 'nowhere/1'];
    const drivers = [...state.drivers.map((d) => d.id), 'nobody'];
    const off = state.offSeason!;
    if (off.phase === 'manufacturers' && rng() < 0.9)
      return Array.from({ length: count }, () => ({
        type: 'manufacturer',
        team: pick(rng, [...state.teams.map((t) => t.id), 'no-team']),
        manufacturer: pick(rng, [...this.makers, 'no-maker']),
        seasons: 1 + Math.floor(rng() * 4),
      }));
    if (off.phase === 'partners' && rng() < 0.9)
      return Array.from({ length: count }, () => ({
        type: 'partner',
        team: pick(rng, [...state.teams.map((t) => t.id), 'no-team']),
        partner: pick(rng, [...state.oilPartners.map((p) => p.id), 'no-oil']),
        seasons: Math.floor(rng() * 5),
      }));
    return Array.from({ length: count }, (): MarketDecision => {
      const seat = pick(rng, seats);
      const what = rng();
      if (what < 0.2) return { type: 'no-offer', seat };
      if (what < 0.5 || (off.offers.length > 0 && what < 0.8)) {
        const offer = off.offers.length && rng() < 0.8 ? pick(rng, off.offers) : { driver: pick(rng, drivers), seat };
        return { type: 'answer', driver: offer.driver, seat: rng() < 0.3 ? null : offer.seat };
      }
      const previous = Object.keys(off.from).find((id) => off.from[id] === seat);
      return { type: 'offer', seat, driver: previous && rng() < 0.5 ? previous : pick(rng, drivers), salary: Math.floor(rng() * 40) - 2, seasons: Math.floor(rng() * 5), status: pick(rng, ['lead', 'equal', 'support'] as const) };
    });
  }
}
