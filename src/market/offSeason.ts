/** From the end of one season to the start of the next. */
import { marketProblems } from './check.ts';
import { agreeDeals, choiceProblem } from './manufacturers.ts';
import { newInSeason } from './midSeason.ts';
import { bestPartner, oilCash, partnerProblem, partnerProblems, withoutOil } from './partners.ts';
import { namedRandom } from './random.ts';
import { View } from './taste.ts';
import type { Contract, ContractStatus, MarketConfig, MarketDecision, MarketNews, MarketState, MarketTeam, MoveReason, NewsType, Offer, OffSeason, RejectedDecision, RejectReason, Seat } from './types.ts';
import { leastScore, offerScore, usualSalary } from './value.ts';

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
/** What a team knows about setting up a manufacturer it has just moved to, and what it learns in a season. */
const NEW_SETUP = 0.4;
const LEARNED = 0.3;

/** Close the season: contracts end, drivers get a year older and the teams get their prize money. */
export function startOffSeason(state: MarketState, config: MarketConfig): MarketState {
  if (state.offSeason) throw new Error('The off-season is on already.');
  const unsuited = partnerProblems(state, config);
  if (unsuited.length) throw new Error(`These partners or tyres don't suit the series: ${unsuited.join('; ')}.`);
  const listed = state.standings.flat();
  if (listed.length !== state.teams.length || state.teams.some((t) => !listed.includes(t.id))) throw new Error('state.standings must have every team exactly once.');
  const s = copyOf(state);
  s.inSeason = null;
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
  for (const t of s.teams) {
    t.brandHistory[t.manufacturer] = (t.brandHistory[t.manufacturer] ?? 0) + 1;
    t.setupKnowledge = Math.min(1, Math.round((t.setupKnowledge + LEARNED) * 100) / 100);
  }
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
  s.offSeason = { phase: 'manufacturers', bidRound: 1, offers: [], from, recalled: {}, swapped: {} };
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
  private readonly contracts: Map<string, Contract>;
  /** Seat id to the driver who had it when the season ended. */
  private readonly lastDrivers: Map<string, string>;
  private readonly s: OffState;
  private readonly config: MarketConfig;

  constructor(s: OffState, config: MarketConfig) {
    this.s = s;
    this.config = config;
    this.view = new View(s, config);
    this.lastDrivers = new Map(Object.entries(s.offSeason.from).map(([driver, seat]) => [seat, driver]));
    this.contracts = new Map(s.contracts.map((c) => [c.driver, c]));
  }

  run(decisions: readonly MarketDecision[]): OffSeasonStep {
    const { s } = this;
    const off = s.offSeason;
    switch (off.phase) {
      case 'manufacturers':
        this.chooseManufacturers(decisions);
        off.phase = 'partners';
        break;
      case 'partners':
        this.choosePartners(decisions);
        off.phase = 'place';
        break;
      case 'place':
        this.placeFactoryDrivers(decisions);
        off.phase = 'place-answers';
        break;
      case 'place-answers':
        this.answerOffers(decisions);
        off.phase = 'retain';
        break;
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

  // --- Manufacturers -----------------------------------------------------------------------------

  private chooseManufacturers(decisions: readonly MarketDecision[]): void {
    const { s } = this;
    const choices = new Map<string, Extract<MarketDecision, { type: 'manufacturer' }>>();
    for (const d of decisions) {
      const reason = d.type !== 'manufacturer' ? 'wrong-phase' : choices.has(d.team) ? 'already-decided' : choiceProblem(s, d, this.config);
      if (reason) this.reject(d, reason);
      else if (d.type === 'manufacturer') choices.set(d.team, d);
    }
    for (const { team, manufacturer, seasons } of agreeDeals(s, this.view, choices, this.config)) {
      const choice = choices.get(team.id);
      if (choice && choice.manufacturer !== manufacturer) this.reject(choice, 'no-place');
      team.manufacturerUntil = s.season + seasons;
      const old = team.manufacturer;
      if (manufacturer === old) continue;
      team.manufacturer = manufacturer;
      s.offSeason.swapped[team.id] = old;
      team.setupKnowledge = NEW_SETUP;
      const facts = { from: old, to: manufacturer, seasons, together: team.brandHistory[old]! };
      this.report('manufacturer-swap', team.id, [], [team.id], facts, 30 + 40 * this.view.teamPlace(team.id));
      for (const seat of team.seats) {
        const contract = seat.driver ? this.contracts.get(seat.driver)! : null;
        if (contract?.holder.type !== 'manufacturer') continue;
        // The driver stays with the old manufacturer, which has to find them something else.
        delete contract.placedAt;
        s.offSeason.recalled[contract.driver] = old;
        seat.driver = null;
        this.report('factory-recall', contract.driver, [contract.driver], [team.id], { manufacturer: old, to: manufacturer }, 75 + 25 * this.view.place(contract.driver));
      }
    }
  }

  private choosePartners(decisions: readonly MarketDecision[]): void {
    const { s, config } = this;
    const choices = new Map<string, Extract<MarketDecision, { type: 'partner' }>>();
    for (const d of decisions) {
      const reason = d.type !== 'partner' ? 'wrong-phase' : choices.has(d.team) ? 'already-decided' : partnerProblem(s, d, config);
      if (reason) this.reject(d, reason);
      else if (d.type === 'partner') choices.set(d.team, d);
    }
    for (const team of withoutOil(s)) {
      const choice = choices.get(team.id);
      const partner = choice ? s.oilPartners.find((p) => p.id === choice.partner)! : bestPartner(s, this.view, team);
      const seasons = choice?.seasons ?? 1 + Math.floor(namedRandom(s.seed, s.season, `partners/seasons/${team.id}`) * config.oil.maxSeasons);
      const old = team.oil.partner;
      team.oil = { partner: partner.id, until: s.season + seasons };
      if (partner.id !== old) this.report('partner-signed', team.id, [], [team.id], { from: old, to: partner.id, kind: partner.type, seasons }, 10 + 25 * this.view.teamPlace(team.id));
    }
    if (config.tyres.rule === 'single') for (const team of s.teams) team.tyre = config.tyres.supplier;
  }

  /** Manufacturers put their own drivers in open seats, then make offers to new ones for their customers. */
  private placeFactoryDrivers(decisions: readonly MarketDecision[]): void {
    const { s } = this;
    const refused = new Set<string>();
    for (const d of decisions) {
      const reason = d.type !== 'no-offer' ? 'wrong-phase' : refused.has(d.seat) ? 'already-decided' : this.seatProblem(d.seat);
      if (reason) this.reject(d, reason);
      else if (d.type === 'no-offer') refused.add(d.seat);
    }
    const seatsAt = (kind: MarketTeam['kind'], maker: string) => this.openSeats().filter(({ team, seat }) => team.kind === kind && team.manufacturer === maker && !refused.has(seat.id));

    for (const { id: maker } of [...s.manufacturers].sort((a, b) => (a.id < b.id ? -1 : 1))) {
      const theirs = s.contracts.filter((c) => c.holder.type === 'manufacturer' && c.holder.id === maker);
      const atCustomers = () => theirs.filter((c) => c.placedAt && this.view.teams.get(c.placedAt)!.kind === 'customer');
      // A seat at the factory team goes to the best of those it called back or has at its customers.
      for (const { team, seat } of seatsAt('factory', maker)) {
        const best = this.bestOf(team, [...theirs.filter((c) => !c.placedAt), ...atCustomers()]);
        if (best && this.goodEnough(team, best.driver) && this.improves(team, seat, best.driver)) this.place(best, team, seat);
      }
      // Those it called back go to another customer, the best driver first.
      for (const contract of theirs.filter((c) => !c.placedAt).sort((a, b) => this.view.place(b.driver) - this.view.place(a.driver))) {
        const at = seatsAt('customer', maker).find(({ team, seat }) => this.improves(team, seat, contract.driver));
        if (at) this.place(contract, at.team, at.seat);
        else this.setFree(contract);
      }
      let places = this.config.factory.drivers - atCustomers().length;
      for (const { team, seat } of seatsAt('customer', maker)) {
        if (places <= 0) break;
        const offer = this.factoryOffer(maker, team, seat);
        if (!offer) continue;
        this.put(offer);
        places--;
      }
    }
  }

  private bestOf(team: MarketTeam, contracts: Contract[]): Contract | undefined {
    const worth = (c: Contract) => this.view.worth(team, this.view.drivers.get(c.driver)!);
    return contracts.sort((a, b) => worth(b) - worth(a) || (a.driver < b.driver ? -1 : 1))[0];
  }

  /** The driver who had a seat, if the team could still keep them. */
  private incumbent(seat: Seat): string | undefined {
    const driver = this.lastDrivers.get(seat.id);
    return driver && this.view.drivers.has(driver) && this.isFree(driver) ? driver : undefined;
  }

  /** Would this driver be better for the team than the one it could keep? */
  private improves(team: MarketTeam, seat: Seat, driver: string): boolean {
    const old = this.incumbent(seat);
    const worth = (id: string) => this.view.worth(team, this.view.drivers.get(id)!);
    return !old || old === driver || worth(driver) > worth(old);
  }

  private place(contract: Contract, team: MarketTeam, seat: Seat): void {
    const { driver, salary } = contract;
    const old = contract.placedAt && this.view.teams.get(contract.placedAt)!.seats.find((x) => x.driver === driver);
    if (old) old.driver = null;
    contract.status = this.statusFor(team, driver);
    contract.placedAt = team.id;
    seat.driver = driver;
    const from = this.lastTeam(driver);
    const facts = { manufacturer: contract.holder.id, salary, seasons: contract.until - this.s.season, status: contract.status };
    this.move(driver, from, team.id, 'placed', facts);
    this.tell('placed', driver, from ? [team.id, from] : [team.id], facts);
  }

  private setFree(contract: Contract): void {
    this.s.contracts.splice(this.s.contracts.indexOf(contract), 1);
    this.contracts.delete(contract.driver);
  }

  /** A manufacturer's offer for a seat at a customer: the best driver who would probably say yes. */
  private factoryOffer(maker: string, team: MarketTeam, seat: Seat): Offer | null {
    for (const driver of this.view.ranking(team)) {
      if (!this.isFree(driver.id) || this.byDriver.has(driver.id)) continue;
      if (!this.improves(team, seat, driver.id)) return null;
      const from = this.lastTeam(driver.id);
      // It doesn't take a driver from its own factory team.
      const last = from ? this.view.teams.get(from)! : null;
      if (last?.kind === 'factory' && last.manufacturer === maker) continue;
      const usual = usualSalary(this.view.place(driver.id), this.config);
      if (usual > this.config.factory.salary) continue;
      const salary = cents(Math.min(this.config.factory.salary, usual * 1.5));
      const offer = { seat: seat.id, driver: driver.id, salary, seasons: this.seasonsFor(team, driver.id), status: this.statusFor(team, driver.id), factory: maker };
      if (offerScore(this.view, driver, team, offer, from) >= this.leastEarly(driver.id, 'place-answers')) return offer;
    }
    return null;
  }

  // --- Offers ------------------------------------------------------------------------------------

  private makeOffers(decisions: readonly MarketDecision[]): void {
    const { phase } = this.s.offSeason;
    const decided = new Set<string>();
    for (const d of decisions) {
      if (d.type !== 'offer' && d.type !== 'no-offer') {
        this.reject(d, 'wrong-phase');
        continue;
      }
      const reason = decided.has(d.seat) ? 'already-decided' : d.type === 'no-offer' ? this.seatProblem(d.seat) : this.offerProblem(d);
      if (reason) {
        this.reject(d, reason);
        continue;
      }
      decided.add(d.seat);
      if (d.type === 'offer') this.put({ seat: d.seat, driver: d.driver, salary: d.salary, seasons: d.seasons, status: d.status });
    }
    for (const { team, seat } of this.openSeats()) {
      if (decided.has(seat.id)) continue;
      const offer = phase === 'retain' ? this.retainOffer(team, seat, this.lastDrivers.get(seat.id)) : this.bestBid(team, seat);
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

  /** A customer team doesn't pay its factory drivers: their manufacturer does. */
  private pays(team: MarketTeam, driver: string): number {
    const contract = this.contracts.get(driver)!;
    return team.kind === 'customer' && contract.holder.type === 'manufacturer' ? 0 : contract.salary;
  }

  /** What a customer team pays its manufacturer for a season. */
  private carPrice(team: MarketTeam): number {
    return team.kind === 'factory' ? 0 : this.s.manufacturers.find((m) => m.id === team.manufacturer)!.price;
  }

  /** What a team's oil partner pays it for a season. */
  private oilMoney(team: MarketTeam): number {
    return oilCash(this.s.oilPartners.find((p) => p.id === team.oil.partner)!, team);
  }

  /** What a team can still promise for next season, with its oil money and after its cars, its contracts and the offers it has out. */
  private moneyLeft(team: MarketTeam): number {
    return team.money + this.oilMoney(team) - this.carPrice(team) - this.mates(team).reduce((sum, id) => sum + this.pays(team, id), 0) - this.offersOf(team).reduce((sum, o) => sum + o.salary, 0);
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
    return this.goodEnough(team, driver) ? this.offerTo(team, seat, driver) : null;
  }

  /** Loyal bosses settle for less. */
  private goodEnough(team: MarketTeam, driver: string): boolean {
    const patience = 0.1 + (0.25 * team.boss.loyalty) / 100;
    return this.view.worth(team, this.view.drivers.get(driver)!) >= this.view.teamPlace(team.id) - patience;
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
    const least = phase === 'answers' ? leastScore(this.view, id, bidRound) - 0.02 : this.leastEarly(id, phase);
    return best.score >= least ? best.offer : undefined;
  }

  /** Before the bidding starts something better may still come. A manufacturer's offer is hard to turn down, though. */
  private leastEarly(driver: string, phase: OffSeason['phase']): number {
    return leastScore(this.view, driver, 1) + this.config.restless * (phase === 'place-answers' ? 0.4 : 1);
  }

  // --- Contracts ---------------------------------------------------------------------------------

  private sign(offer: Offer, how: 'signed' | 're-signed' | 'filled'): void {
    const { s } = this;
    const team = this.view.teamOf(offer.seat);
    const season = s.season + 1;
    const { driver, salary, seasons, status } = offer;
    // A factory team's drivers have their contract with the manufacturer.
    const maker = offer.factory ?? (team.kind === 'factory' ? team.manufacturer : null);
    const contract: Contract = {
      driver,
      ...(maker ? { holder: { type: 'manufacturer', id: maker }, placedAt: team.id } : { holder: { type: 'team', id: team.id } }),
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
    const facts = { salary, seasons, status, ...(maker && { manufacturer: maker }) };
    // Only a new team is a move.
    if (from !== team.id) this.move(driver, from, team.id, how === 'filled' ? 'filled' : 'signed', facts);
    this.tell(from === team.id ? 're-signed' : 'signed', driver, from === team.id || !from ? [team.id] : [team.id, from], facts);
  }

  private move(driver: string, from: string | null, to: string | null, reason: MoveReason, facts: Record<string, string | number>): void {
    const recalledBy = this.s.offSeason.recalled[driver];
    this.s.moves.push({ season: this.s.season + 1, round: null, driver, from, to, reason, facts: recalledBy ? { ...facts, recalledBy } : facts });
  }

  private tell(type: NewsType, driver: string, teams: string[], facts: Record<string, string | number>): void {
    const weight = type === 're-signed' ? 0.5 : 1;
    this.report(type, driver, [driver], teams, facts, weight * (60 * this.view.place(driver) + 40 * Math.max(...teams.map((t) => this.view.teamPlace(t)))));
  }

  /** `about`: the driver or team it is about, which makes the id. */
  private report(type: NewsType, about: string, drivers: string[], teams: string[], facts: Record<string, string | number>, importance: number): void {
    const season = this.s.season + 1;
    this.news.push({ id: `s${season}-off-${type}-${about}`, season, round: null, type, drivers, teams, facts, importance: Math.round(importance) });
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
    for (const team of s.teams) {
      team.money = cents(team.money + this.oilMoney(team) - this.carPrice(team));
      for (const id of this.mates(team)) team.money = cents(team.money - this.pays(team, id) + this.view.drivers.get(id)!.backing);
    }
    s.season++;
    s.inSeason = newInSeason(s.standings);
    s.standings = [];
    (s as MarketState).offSeason = null;
  }
}
