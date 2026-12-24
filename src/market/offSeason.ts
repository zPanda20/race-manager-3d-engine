/** From the end of one season to the start of the next. */
import { marketProblems } from './check.ts';
import { namedRandom } from './random.ts';
import type { ContractStatus, MarketConfig, MarketDecision, MarketNews, MarketState, MarketTeam, MoveReason, NewsType, Offer, OffSeason, RejectedDecision, RejectReason, Seat } from './types.ts';
import { leastScore, offerScore, usualSalary, View } from './value.ts';

export interface OffSeasonStep {
  state: MarketState;
  news: MarketNews[];
  /** Decisions that weren't possible, and why. The AI decided those. */
  rejected: RejectedDecision[];
}

type OffState = MarketState & { offSeason: OffSeason };

/** A copy to work on. Old moves never change, so both states can have the same ones. */
const copyOf = <T extends MarketState>(state: T): T => ({ ...(JSON.parse(JSON.stringify({ ...state, moves: [] })) as T), moves: [...state.moves] });
/** Whole cents, so that sums stay readable. */
const cents = (v: number) => Math.floor(v * 100) / 100;

/** Close the season: contracts end, drivers get a year older and the teams get their prize money. */
export function startOffSeason(state: MarketState, config: MarketConfig): MarketState {
  if (state.offSeason) throw new Error('The off-season is on already.');
  const listed = state.standings.flat();
  if (listed.length !== state.teams.length || state.teams.some((t) => !listed.includes(t.id))) throw new Error('state.standings must have every team exactly once.');
  const s = copyOf(state);
  const alive = new Set(s.drivers.map((d) => d.id));
  // A driver the game took off the list has retired, and may still have a seat.
  const problems = marketProblems({ ...s, drivers: [...s.drivers, ...retiredFrom(s, alive).map((id) => ({ ...s.drivers[0]!, id }))] });
  if (problems.length) throw new Error(`This market can't start an off-season: ${problems.join('; ')}.`);
  const seats = s.teams.reduce((n, t) => n + t.seats.length, 0);
  if (s.drivers.length < seats) throw new Error(`${s.drivers.length} drivers can't fill ${seats} seats.`);

  for (const table of s.standings)
    table.forEach((id, i) => {
      const team = s.teams.find((t) => t.id === id)!;
      const { first, last } = config.prize;
      team.money = cents(team.money + team.seats.length * (table.length > 1 ? first + ((last - first) * i) / (table.length - 1) : first));
    });
  for (const d of s.drivers) {
    d.age++;
    delete d.outUntilRound;
  }

  s.contracts = s.contracts.filter((c) => c.until > s.season && alive.has(c.driver));
  const signed = new Set(s.contracts.map((c) => c.driver));
  const from: Record<string, string> = {};
  for (const team of s.teams)
    for (const seat of team.seats) {
      delete seat.cover;
      const driver = seat.driver!;
      from[driver] = seat.id;
      if (!alive.has(driver)) s.moves.push({ season: s.season + 1, round: null, driver, from: team.id, to: null, reason: 'retired', facts: {} });
      if (!signed.has(driver)) seat.driver = null;
    }
  s.offSeason = { phase: 'retain', bidRound: 1, offers: [], from };
  return s;
}

const retiredFrom = (s: MarketState, alive: Set<string>) => s.teams.flatMap((t) => t.seats.map((x) => x.driver!)).filter((id) => id && !alive.has(id));

/** The next step. Every choice that isn't among the decisions is made by the AI. */
export function stepOffSeason(state: MarketState, decisions: readonly MarketDecision[], config: MarketConfig): OffSeasonStep {
  if (!state.offSeason) throw new Error('The off-season is not on.');
  return new Step(copyOf(state) as OffState, config).run(decisions);
}

class Step {
  private readonly news: MarketNews[] = [];
  private readonly rejected: RejectedDecision[] = [];
  /** This step's offers, by the team that makes them and by the driver who gets them. */
  private readonly byTeam = new Map<string, Offer[]>();
  private readonly byDriver = new Map<string, Offer[]>();
  private readonly view: View;
  private readonly contracts: Map<string, MarketState['contracts'][number]>;
  private readonly s: OffState;
  private readonly config: MarketConfig;

  constructor(s: OffState, config: MarketConfig) {
    this.s = s;
    this.config = config;
    this.view = new View(s, config);
    this.contracts = new Map(s.contracts.map((c) => [c.driver, c]));
  }

  run(decisions: readonly MarketDecision[]): OffSeasonStep {
    const { s } = this;
    const off = s.offSeason;
    switch (off.phase) {
      case 'retain':
      case 'bid':
        this.makeOffers(decisions);
        off.phase = off.phase === 'retain' ? 'retain-answers' : 'answers';
        break;
      case 'retain-answers':
      case 'answers':
        this.answerOffers(decisions);
        if (off.phase === 'answers') off.bidRound++;
        off.phase = off.bidRound > this.config.bidRounds || !this.openSeats().length ? 'fill' : 'bid';
        break;
      case 'fill':
        for (const decision of decisions) this.reject(decision, 'wrong-phase');
        this.fill();
        this.startSeason();
    }
    return { state: s, news: this.news, rejected: this.rejected };
  }

  private reject(decision: MarketDecision, reason: RejectReason): void {
    this.rejected.push({ decision, reason });
  }

  /** The best teams first, as drivers see them. */
  private openSeats(): { team: MarketTeam; seat: Seat }[] {
    return this.s.teams
      .flatMap((team) => team.seats.filter((seat) => seat.driver === null).map((seat) => ({ team, seat })))
      .sort((a, b) => this.view.teamPlace(b.team.id) - this.view.teamPlace(a.team.id) || (a.seat.id < b.seat.id ? -1 : 1));
  }

  private isFree(driver: string): boolean {
    return !this.contracts.has(driver);
  }

  /** The team a driver raced for, or null. */
  private lastTeam(driver: string): string | null {
    const seat = this.s.offSeason.from[driver];
    return seat ? this.view.teamOf(seat).id : null;
  }

  private put(offer: Offer): void {
    this.s.offSeason.offers.push(offer);
    const add = (map: Map<string, Offer[]>, key: string) => map.set(key, [...(map.get(key) ?? []), offer]);
    add(this.byTeam, this.view.teamOf(offer.seat).id);
    add(this.byDriver, offer.driver);
  }

  private offersOf(team: MarketTeam): readonly Offer[] {
    return this.byTeam.get(team.id) ?? [];
  }

  // --- Offers ------------------------------------------------------------------------------------

  private makeOffers(decisions: readonly MarketDecision[]): void {
    const { from, phase } = this.s.offSeason;
    const last = new Map(Object.entries(from).map(([driver, seat]) => [seat, driver]));
    const decided = new Set<string>();
    for (const d of decisions) {
      const reason = d.type === 'answer' ? 'wrong-phase' : decided.has(d.seat) ? 'already-decided' : d.type === 'no-offer' ? this.seatProblem(d.seat) : this.offerProblem(d);
      if (reason || d.type === 'answer') {
        this.reject(d, reason ?? 'wrong-phase');
        continue;
      }
      decided.add(d.seat);
      if (d.type === 'offer') this.put({ seat: d.seat, driver: d.driver, salary: d.salary, seasons: d.seasons, status: d.status });
    }
    for (const { team, seat } of this.openSeats()) {
      if (decided.has(seat.id)) continue;
      const offer = phase === 'retain' ? this.retainOffer(team, seat, last.get(seat.id)) : this.bestBid(team, seat);
      if (offer) this.put(offer);
    }
  }

  private seatProblem(id: string): RejectReason | null {
    const seat = this.s.teams.flatMap((t) => t.seats).find((x) => x.id === id);
    return !seat ? 'no-such-seat' : seat.driver !== null ? 'seat-taken' : null;
  }

  private offerProblem(o: Offer): RejectReason | null {
    const problem = this.seatProblem(o.seat);
    if (problem) return problem;
    if (!this.view.drivers.has(o.driver)) return 'no-such-driver';
    if (!this.isFree(o.driver)) return 'driver-not-free';
    const { phase, from } = this.s.offSeason;
    if (phase === 'retain' && from[o.driver] !== o.seat) return 'not-their-driver';
    if (!Number.isInteger(o.seasons) || o.seasons < 1 || o.seasons > this.config.maxSeasons) return 'bad-contract';
    if (!Number.isFinite(o.salary) || o.salary < 0 || !['lead', 'equal', 'support'].includes(o.status)) return 'bad-contract';
    const team = this.view.teamOf(o.seat);
    const theirs = this.offersOf(team);
    if (theirs.some((x) => x.driver === o.driver)) return 'already-decided';
    if (o.status === 'lead' && (theirs.some((x) => x.status === 'lead') || this.mates(team).some((id) => this.contracts.get(id)!.status === 'lead'))) return 'two-leads';
    return o.salary > this.moneyLeft(team) ? 'no-money' : null;
  }

  /** Drivers already signed for next season. */
  private mates(team: MarketTeam): string[] {
    return team.seats.flatMap((x) => (x.driver ? [x.driver] : []));
  }

  /** What a team can still promise for next season, after its contracts and the offers it has out. */
  private moneyLeft(team: MarketTeam): number {
    return team.money - this.mates(team).reduce((sum, id) => sum + this.contracts.get(id)!.salary, 0) - this.offersOf(team).reduce((sum, o) => sum + o.salary, 0);
  }

  /** The AI's offer to a driver, or null if the team can't pay anything near what they usually earn. */
  private offerTo(team: MarketTeam, seat: Seat, driver: string): Offer | null {
    const withoutOffer = team.seats.filter((x) => x.driver === null && !this.offersOf(team).some((o) => o.seat === x.id)).length;
    // Something has to be left for the team's other seats.
    const budget = this.moneyLeft(team) - Math.max(0, withoutOffer - 1) * this.config.salary.min;
    const share = budget / Math.max(1, withoutOffer);
    const usual = usualSalary(this.view.place(driver), this.config);
    // A rich team pays up to half more. Others stretch for one driver, up to 60% of what they have.
    const most = Math.max(share, budget * 0.6);
    if (most < usual * 0.7) return null;
    const salary = cents(Math.min(most, usual * (1 + 0.5 * Math.max(0, Math.min(1, share / usual - 1)))));
    return { seat: seat.id, driver, salary, seasons: this.seasonsFor(team, driver), status: this.statusFor(team, driver) };
  }

  private seasonsFor(team: MarketTeam, driver: string): number {
    const { age } = this.view.drivers.get(driver)!;
    const longest = Math.min(this.config.maxSeasons, age >= 37 ? 1 : age >= 34 ? 2 : Infinity);
    return 1 + Math.floor(namedRandom(this.s.seed, this.s.season, `seasons/${team.id}/${driver}`) * longest);
  }

  private statusFor(team: MarketTeam, driver: string): ContractStatus {
    const others = [...this.mates(team).map((id) => ({ id, status: this.contracts.get(id)!.status })), ...this.offersOf(team).map((o) => ({ id: o.driver, status: o.status }))];
    if (!others.length) return 'equal';
    const best = Math.max(...others.map((o) => this.view.place(o.id)));
    const ahead = this.view.place(driver) - best;
    if (ahead > 0.15 && !others.some((o) => o.status === 'lead')) return 'lead';
    return ahead < -0.3 ? 'support' : 'equal';
  }

  /** Keep the driver who had the seat, unless the team should be able to get a clearly better one. */
  private retainOffer(team: MarketTeam, seat: Seat, driver: string | undefined): Offer | null {
    const def = driver && this.view.drivers.get(driver);
    if (!def || !this.isFree(driver)) return null;
    const patience = 0.1 + (0.25 * team.boss.loyalty) / 100;
    return this.view.worth(team, def) < this.view.teamPlace(team.id) - patience ? null : this.offerTo(team, seat, driver);
  }

  /** The best free agent who would probably say yes, and hasn't got a better offer already. */
  private bestBid(team: MarketTeam, seat: Seat): Offer | null {
    const { bidRound } = this.s.offSeason;
    for (const driver of this.view.ranking(team)) {
      if (!this.isFree(driver.id)) continue;
      const offer = this.offerTo(team, seat, driver.id);
      if (!offer) continue;
      const from = this.lastTeam(driver.id);
      const score = offerScore(this.view, driver, team, offer, from);
      if (score < leastScore(this.view, driver.id, bidRound)) continue;
      const rivals = this.byDriver.get(driver.id) ?? [];
      if (rivals.some((o) => offerScore(this.view, driver, this.view.teamOf(o.seat), o, from) >= score)) continue;
      return offer;
    }
    return null;
  }

  // --- Answers -----------------------------------------------------------------------------------

  private answerOffers(decisions: readonly MarketDecision[]): void {
    const off = this.s.offSeason;
    const answers = new Map<string, string | null>();
    for (const d of decisions) {
      if (d.type !== 'answer') this.reject(d, 'wrong-phase');
      else if (!this.view.drivers.has(d.driver)) this.reject(d, 'no-such-driver');
      else if (answers.has(d.driver)) this.reject(d, 'already-decided');
      else if (d.seat !== null && !off.offers.some((o) => o.driver === d.driver && o.seat === d.seat)) this.reject(d, 'no-such-offer');
      else answers.set(d.driver, d.seat);
    }
    const { offers } = off;
    off.offers = [];
    for (const driver of [...new Set(offers.map((o) => o.driver))].sort()) {
      const theirs = offers.filter((o) => o.driver === driver);
      const taken = answers.has(driver) ? theirs.find((o) => o.seat === answers.get(driver)) : this.choose(driver, theirs);
      if (taken) this.sign(taken, off.phase === 'retain-answers' ? 're-signed' : 'signed');
    }
  }

  private choose(id: string, offers: Offer[]): Offer | undefined {
    const driver = this.view.drivers.get(id)!;
    const from = this.lastTeam(id);
    const { phase, bidRound } = this.s.offSeason;
    const scored = offers.map((offer) => {
      const team = this.view.teamOf(offer.seat);
      return { offer, team: team.id, score: offerScore(this.view, driver, team, offer, from) + 0.02 * this.view.taste(id, team.id) };
    });
    // Equal: their own team first, then by id.
    scored.sort((a, b) => b.score - a.score || Number(b.team === from) - Number(a.team === from) || (a.team < b.team ? -1 : 1));
    const best = scored[0]!;
    // Before the bidding starts, something better may still come.
    const least = leastScore(this.view, id, bidRound) + (phase === 'retain-answers' ? this.config.restless : -0.02);
    return best.score >= least ? best.offer : undefined;
  }

  // --- Contracts ---------------------------------------------------------------------------------

  private sign(offer: Offer, how: 'signed' | 're-signed' | 'filled'): void {
    const { s } = this;
    const team = this.view.teamOf(offer.seat);
    const season = s.season + 1;
    const { driver, salary, seasons, status } = offer;
    const contract = {
      driver,
      holder: { type: 'team' as const, id: team.id },
      from: season,
      until: s.season + seasons,
      salary,
      buyout: cents(salary * this.config.buyout),
      status,
    };
    s.contracts.push(contract);
    this.contracts.set(driver, contract);
    team.seats.find((x) => x.id === offer.seat)!.driver = driver;
    const from = this.lastTeam(driver);
    const facts = { salary, seasons, status };
    // Only a new team is a move.
    if (from !== team.id) this.move(driver, from, team.id, how === 'filled' ? 'filled' : 'signed', facts);
    this.tell(from === team.id ? 're-signed' : 'signed', driver, from === team.id || !from ? [team.id] : [team.id, from], facts);
  }

  private move(driver: string, from: string | null, to: string | null, reason: MoveReason, facts: Record<string, string | number>): void {
    this.s.moves.push({ season: this.s.season + 1, round: null, driver, from, to, reason, facts });
  }

  private tell(type: NewsType, driver: string, teams: string[], facts: Record<string, string | number>): void {
    const season = this.s.season + 1;
    const weight = type === 're-signed' ? 0.5 : 1;
    const importance = Math.round(weight * (60 * this.view.place(driver) + 40 * Math.max(...teams.map((t) => this.view.teamPlace(t)))));
    this.news.push({ id: `s${season}-off-${type}-${driver}`, season, round: null, type, drivers: [driver], teams, facts, importance });
  }

  private fill(): void {
    for (const { team, seat } of this.openSeats()) {
      const best = this.view.ranking(team).find((d) => this.isFree(d.id))!;
      const salary = cents(Math.max(0, Math.min(this.config.salary.min, this.moneyLeft(team))));
      const status = this.statusFor(team, best.id);
      this.sign({ seat: seat.id, driver: best.id, salary, seasons: 1, status }, 'filled');
    }
  }

  private startSeason(): void {
    const { s } = this;
    for (const driver of Object.keys(s.offSeason.from).sort()) {
      if (!this.view.drivers.has(driver) || !this.isFree(driver)) continue;
      const from = this.lastTeam(driver)!;
      this.move(driver, from, null, 'released', { lastSeason: s.season });
      this.tell('released', driver, [from], { lastSeason: s.season });
    }
    for (const team of s.teams)
      for (const id of this.mates(team)) team.money = cents(team.money - this.contracts.get(id)!.salary + this.view.drivers.get(id)!.backing);
    s.season++;
    s.standings = [];
    (s as MarketState).offSeason = null;
  }
}
