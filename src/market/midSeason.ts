/**
 * What happens to drivers during a season: injuries, pressure and the rare change. Every change has a
 * reason that happened in the game. Nothing here is random, and nothing it imports can be.
 */
import { marketProblems } from './check.ts';
import type {
  Contract, Form, InSeason, MarketConfig, MarketDecision, MarketNews, MarketState, MarketTeam, MidSeasonReason, NewsType, Pressure, PressureReason,
  RaceReport, RejectedDecision, RejectReason, RoundReport, Seat,
} from './types.ts';
import { clamp, leastScore, offerScore, Ranks, usualSalary } from './value.ts';

export interface RoundStep {
  state: MarketState;
  news: MarketNews[];
  /** Decisions that weren't possible, and why. */
  rejected: RejectedDecision[];
}

type Facts = Record<string, string | number>;
interface Cause {
  reason: PressureReason;
  facts: Facts;
  /** How far below what is asked of them, for `results`. */
  gap: number;
}

export const newInSeason = (previous: string[][]): InSeason => ({ previous, rounds: {}, form: {}, clashes: {}, broken: {}, unbacked: {}, pressure: {}, approaches: {}, newcomers: {} });

/** The limits in a season of this many rounds. */
export function seasonLimits(rounds: number) {
  return {
    /** How many rounds a driver is judged on. */
    judged: rounds >= 12 ? 5 : 3,
    /** Nobody is replaced before this round has been raced. */
    from: Math.ceil(rounds / 4),
    /** The last round after which anybody is. */
    to: rounds - Math.ceil(rounds / 8) - 1,
    /** Warning and final chance are one step. */
    short: rounds < 8,
    /** Too few rounds for anything but injury cover. */
    closed: rounds < 5,
  };
}

const cents = (v: number) => Math.floor(v * 100) / 100;
const average = (list: number[]) => list.reduce((a, b) => a + b, 0) / list.length;
const tenths = (v: number) => Math.round(v * 10) / 10;

/** After each round, with the choices players made since the last one. The AI makes the others. */
export function afterRound(state: MarketState, report: RoundReport, decisions: readonly MarketDecision[], config: MarketConfig): RoundStep {
  if (state.offSeason) throw new Error('The off-season is on.');
  const problems = [...marketProblems(state), ...reportProblems(state, report)];
  if (problems.length) throw new Error(`This round can't be right: ${problems.join('; ')}.`);
  // Old moves never change, so both states can have the same ones.
  const s: MarketState = { ...(JSON.parse(JSON.stringify({ ...state, moves: [] })) as MarketState), moves: [...state.moves] };
  s.inSeason ??= newInSeason([]);
  return new Round(s as MarketState & { inSeason: InSeason }, report, decisions, config).run();
}

function reportProblems(state: MarketState, { round, rounds, races }: RoundReport): string[] {
  const out: string[] = [];
  if (!Number.isInteger(round) || !Number.isInteger(rounds) || round < 1 || round > rounds) out.push(`there is no round ${round} of ${rounds}`);
  const seats = new Map(state.teams.flatMap((t) => t.seats.map((x) => [x.id, { team: t.id, racing: x.cover ?? x.driver }] as const)));
  const seen = new Set<string>();
  for (const race of races) {
    const racing = new Set(race.results.map((r) => r.driver));
    for (const { seat, driver } of race.results) {
      const at = seats.get(seat);
      if (!at) out.push(`there is no seat "${seat}"`);
      else if (at.racing !== driver) out.push(`${driver} doesn't race for ${seat}`);
      else if ((state.inSeason?.rounds[at.team] ?? 0) >= round) out.push(`${at.team} has raced round ${round} already`);
      if (seen.has(seat)) out.push(`${seat} is in the results twice`);
      seen.add(seat);
    }
    for (const c of race.crashes) if (!c.drivers.length || c.drivers.length > 2 || c.drivers.some((d) => !racing.has(d))) out.push(`a crash of ${c.drivers.join(' and ') || 'nobody'}, who didn't both race`);
  }
  return out;
}

class Round {
  private readonly news: MarketNews[] = [];
  private readonly rejected: RejectedDecision[] = [];
  private readonly ranks: Ranks;
  private readonly contracts: Map<string, Contract>;
  private readonly limits: ReturnType<typeof seasonLimits>;
  /** Who is free. null: look again, because a seat, a contract or an injury has changed. */
  private freeNow: string[] | null = null;
  /** Drivers who have changed seat after this round. */
  private readonly moved = new Set<string>();
  /** Decisions by what they are about. Those left at the end were for nobody. */
  private readonly open: Set<MarketDecision>;
  private readonly s: MarketState & { inSeason: InSeason };
  private readonly report: RoundReport;
  private readonly config: MarketConfig;

  constructor(s: MarketState & { inSeason: InSeason }, report: RoundReport, decisions: readonly MarketDecision[], config: MarketConfig) {
    this.s = s;
    this.report = report;
    this.config = config;
    this.ranks = new Ranks(s, config, s.inSeason.previous);
    this.contracts = new Map(s.contracts.map((c) => [c.driver, c]));
    this.limits = seasonLimits(report.rounds);
    this.open = new Set(decisions);
  }

  run(): RoundStep {
    const { round, rounds, races } = this.report;
    for (const race of races) this.remember(race);
    for (const race of races) {
      const teams = this.teamsIn(race);
      this.returns(teams);
      if (round < rounds) this.injuries(race);
    }
    // Everything a player sends is about a round that has just been raced, so it is looked at last.
    for (const race of races) {
      const teams = this.teamsIn(race);
      if (!this.limits.closed && round < rounds) this.changes(teams);
    }
    for (const d of this.open) this.reject(d, this.leftOver(d));
    return { state: this.s, news: this.news, rejected: this.rejected };
  }

  private teamsIn(race: RaceReport): MarketTeam[] {
    const ids = new Set(race.results.map((r) => this.ranks.teamOf(r.seat).id));
    return this.s.teams.filter((t) => ids.has(t.id));
  }

  private reject(decision: MarketDecision, reason: RejectReason): void {
    this.open.delete(decision);
    this.rejected.push({ decision, reason });
  }

  /** Take the first decision of this kind out, and turn any others down. */
  private take<T extends MarketDecision['type']>(type: T, about: (d: Extract<MarketDecision, { type: T }>) => boolean): Extract<MarketDecision, { type: T }> | undefined {
    const all = [...this.open].filter((d): d is Extract<MarketDecision, { type: T }> => d.type === type && about(d as Extract<MarketDecision, { type: T }>));
    for (const d of all.slice(1)) this.reject(d, 'already-decided');
    if (all[0]) this.open.delete(all[0]);
    return all[0];
  }

  private leftOver(d: MarketDecision): RejectReason {
    if (d.type === 'answer') return this.ranks.drivers.has(d.driver) ? 'no-such-offer' : 'no-such-driver';
    if (d.type !== 'replace' && d.type !== 'approach' && d.type !== 'keep' && d.type !== 'cover') return 'wrong-phase';
    if (!this.s.teams.some((t) => t.seats.some((x) => x.id === d.seat))) return 'no-such-seat';
    return d.type === 'cover' ? 'not-injured' : this.limits.closed || this.report.round === this.report.rounds ? 'closed' : 'no-reason';
  }

  // --- What happened -----------------------------------------------------------------------------

  /** What the car should do in this race, 0 to 1. Good cars don't win everything, so it stays off the ends. */
  private expected(team: MarketTeam, teams: MarketTeam[]): number {
    if (!this.config.effects.pace) return 0.5;
    const level = (t: MarketTeam) => this.s.manufacturers.find((m) => m.id === t.manufacturer)!.carLevel;
    const mine = level(team);
    const below = teams.filter((t) => level(t) < mine).length + teams.filter((t) => level(t) === mine).length / 2;
    return 0.5 + 0.6 * (below / teams.length - 0.5);
  }

  private remember(race: RaceReport): void {
    const { inSeason } = this.s;
    const { round } = this.report;
    const teams = this.teamsIn(race);
    const n = race.results.length;
    const rows = race.results.map((r, i) => ({ ...r, team: this.ranks.teamOf(r.seat), position: i + 1, place: n > 1 ? 1 - i / (n - 1) : 1, counts: r.retired !== 'not-their-fault' }));
    for (const r of rows) {
      const mate = rows.find((x) => x.team === r.team && x !== r && x.counts);
      const form: Form = { round, position: r.position, place: r.place, expected: this.expected(r.team, teams), mate: mate ? { place: mate.place, position: mate.position } : null, points: r.points, counts: r.counts };
      inSeason.form[r.driver] = [...(inSeason.form[r.driver] ?? []), form].slice(-5);
      if (r.driver in inSeason.newcomers) inSeason.newcomers[r.driver]!++;
    }
    for (const t of teams) inSeason.rounds[t.id] = round;
    const teamOf = new Map(rows.map((r) => [r.driver, r.team.id]));
    for (const { drivers, speed } of race.crashes) {
      const [a, b] = drivers.map((d) => teamOf.get(d)!);
      if (a && a === b && speed >= this.config.midSeason.clashSpeed) (inSeason.clashes[a] ??= []).push(round);
    }
    for (const { favoured, over } of race.teamOrders ?? []) {
      const status = (d: string) => this.contracts.get(d)?.status;
      // A lead driver never makes way, and an equal one only for a lead driver.
      if (teamOf.get(favoured) === teamOf.get(over) && (status(over) === 'lead' || (status(over) === 'equal' && status(favoured) !== 'lead'))) inSeason.broken[over] = round;
    }
    for (const { driver } of rows) {
      const def = this.ranks.drivers.get(driver)!;
      const last = inSeason.form[driver]!.slice(-this.limits.judged);
      const contract = this.contracts.get(driver);
      if (!contract || !(def.backing > 0) || this.limits.closed || last.length < this.limits.judged || last.some((f) => f.points > 0)) continue;
      // The backers take back what they paid for the rest of the season.
      const team = teams.find((t) => t.id === teamOf.get(driver))!;
      team.money = cents(team.money - def.backing * this.left());
      def.backing = 0;
      inSeason.unbacked[driver] = round;
    }
  }

  /** The part of the season that is still to come. */
  private left(): number {
    return 1 - this.report.round / this.report.rounds;
  }

  // --- Injuries ----------------------------------------------------------------------------------

  /** Can race in the next round and has no seat. */
  private free(): string[] {
    return (this.freeNow ??= this.findFree());
  }

  private findFree(): string[] {
    const { round } = this.report;
    const covering = new Set(this.s.teams.flatMap((t) => t.seats.flatMap((x) => (x.cover ? [x.cover] : []))));
    return this.s.drivers.filter((d) => !this.contracts.has(d.id) && !covering.has(d.id) && !this.moved.has(d.id) && !((d.outUntilRound ?? 0) > round)).map((d) => d.id);
  }

  private worth(team: MarketTeam, driver: string): number {
    return this.ranks.worth(team, this.ranks.drivers.get(driver)!);
  }

  private bestOf(team: MarketTeam, drivers: string[]): string | undefined {
    return [...drivers].sort((a, b) => this.worth(team, b) - this.worth(team, a) || (a < b ? -1 : 1))[0];
  }

  private injuries(race: RaceReport): void {
    const { injury } = this.config.midSeason;
    const { round, rounds } = this.report;
    const hardest = new Map<string, number>();
    for (const c of race.crashes) for (const d of c.drivers) hardest.set(d, Math.max(hardest.get(d) ?? 0, c.speed));
    for (const { seat: id, driver } of race.results) {
      const speed = hardest.get(driver) ?? 0;
      if (speed < injury.speed) continue;
      const team = this.ranks.teamOf(id);
      const seat = team.seats.find((x) => x.id === id)!;
      const def = this.ranks.drivers.get(driver)!;
      const wasCover = seat.cover === driver;
      // A stand-in whose driver has just come back has no seat to give up.
      if (!wasCover && seat.driver !== driver) {
        def.outUntilRound = round + Math.min(4, 1 + Math.floor((speed - injury.speed) / injury.perRound));
        this.freeNow = null;
        continue;
      }
      const wish = this.take('cover', (d) => d.seat === id);
      const able = this.free();
      const chosen = wish && able.includes(wish.driver) ? wish.driver : this.bestOf(team, able);
      if (wish && chosen !== wish.driver) this.reject(wish, this.ranks.drivers.has(wish.driver) ? 'driver-not-free' : 'no-such-driver');
      // Without anybody to stand in, they race on.
      if (!chosen) continue;
      const out = Math.min(4, 1 + Math.floor((speed - injury.speed) / injury.perRound));
      def.outUntilRound = round + out;
      const facts = { rounds: Math.min(out, rounds - round), speed: tenths(speed), cover: chosen };
      this.tell('injured', [driver, chosen], [team.id], facts, 40 + 40 * this.ranks.place(driver));
      if (wasCover) {
        this.move(driver, team.id, null, 'injury', { rounds: facts.rounds, speed: facts.speed });
        delete this.s.inSeason.newcomers[driver];
      }
      this.move(chosen, null, team.id, 'injury', { replaces: driver, rounds: facts.rounds });
      seat.cover = chosen;
      this.freeNow = null;
      this.join(chosen);
    }
  }

  /** Drivers who have missed their rounds come back, unless their stand-in did clearly better. */
  private returns(teams: MarketTeam[]): void {
    const { round } = this.report;
    for (const team of teams)
      for (const seat of team.seats) {
        const { cover } = seat;
        const driver = seat.driver!;
        const def = this.ranks.drivers.get(driver)!;
        // After the last round nobody needs a stand-in any more.
        if (!cover || ((def.outUntilRound ?? 0) > round && round < this.report.rounds)) continue;
        delete seat.cover;
        delete def.outUntilRound;
        this.freeNow = null;
        const raced = (id: string) => (this.s.inSeason.form[id] ?? []).filter((f) => f.counts);
        const reserve = raced(cover);
        const usual = raced(driver);
        const better = reserve.length >= 2 && usual.length > 0 ? average(reserve.map((f) => f.place)) - average(usual.map((f) => f.place)) : 0;
        const keeps = better > this.config.midSeason.behind.max && team.boss.loyalty < this.config.midSeason.loyalBoss && !this.limits.closed && this.windowOpen() && this.room(teams) >= 1 && !this.take('keep', (d) => d.seat === seat.id);
        if (keeps) {
          const facts = { races: usual.length, position: tenths(average(usual.map((f) => f.position))), coverRaces: reserve.length, coverPosition: tenths(average(reserve.map((f) => f.position))) };
          this.dismiss(team, seat, 'results', facts);
          this.hire(team, seat, cover, 'results', { replaces: driver, ...facts }, team.id);
          continue;
        }
        this.move(cover, team.id, null, 'injury', { returned: driver });
        delete this.s.inSeason.newcomers[cover];
        this.tell('returned', [driver, cover], [team.id], { cover }, 20 + 40 * this.ranks.place(driver));
      }
  }

  // --- Pressure ----------------------------------------------------------------------------------

  /** The rounds a driver is judged on, without those that don't count. */
  private recent(driver: string): Form[] {
    const { round } = this.report;
    return (this.s.inSeason.form[driver] ?? []).filter((f) => f.counts && f.round > round - this.limits.judged);
  }

  /** Why this driver could lose the seat, if there is a reason now. */
  private cause(team: MarketTeam, seat: Seat): Cause | null {
    const { inSeason } = this.s;
    const { round } = this.report;
    const { behind } = this.config.midSeason;
    const driver = seat.driver!;
    if (seat.cover || this.moved.has(driver)) return null;

    const form = this.recent(driver);
    const judged = form.filter((f) => f.mate);
    if (judged.length >= Math.ceil((this.limits.judged + 1) / 2)) {
      const place = average(judged.map((f) => f.place));
      const asked = behind.min + ((behind.max - behind.min) * team.boss.patience) / 100;
      const belowCar = average(judged.map((f) => f.expected)) - place;
      const belowMate = average(judged.map((f) => f.mate!.place)) - place;
      if (belowCar > asked && belowMate > asked) {
        const facts = { races: judged.length, points: judged.reduce((sum, f) => sum + f.points, 0), position: tenths(average(judged.map((f) => f.position))), matePosition: tenths(average(judged.map((f) => f.mate!.position))) };
        return { reason: 'results', facts, gap: Math.min(belowCar, belowMate) };
      }
    }

    // Broken promises and crashes between teammates: the one the team would miss least, or the one who was let down.
    if (inSeason.broken[driver]) return { reason: 'fallout', facts: { brokenPromise: this.contracts.get(driver)!.status, round: inSeason.broken[driver]! }, gap: 0 };
    const crashes = (inSeason.clashes[team.id] ?? []).filter((r) => r > round - 5).length;
    const least = this.leastMissed(team);
    if (crashes >= 2 && least === driver) return { reason: 'fallout', facts: { crashes, rounds: Math.min(5, round) }, gap: 0 };

    if (inSeason.unbacked[driver]) return { reason: 'money', facts: { backersLeft: inSeason.unbacked[driver]! }, gap: 0 };
    if (team.money < 0 && least === driver) return { reason: 'money', facts: { money: team.money }, gap: 0 };
    return null;
  }

  /** Of a team's drivers, the one it is worth least to keep. */
  private leastMissed(team: MarketTeam): string {
    const value = (id: string) => this.worth(team, id) + this.ranks.drivers.get(id)!.backing / this.config.salary.max;
    return team.seats.map((x) => x.driver!).sort((a, b) => value(a) - value(b) || (a < b ? -1 : 1))[0]!;
  }

  private windowOpen(): boolean {
    const { round } = this.report;
    return round >= this.limits.from && round <= this.limits.to;
  }

  /** How many more seats may change this season among these teams. Injuries don't count. */
  private room(teams: MarketTeam[]): number {
    const ids = new Set(teams.map((t) => t.id));
    const cars = teams.reduce((n, t) => n + t.seats.length, 0);
    const used = this.s.moves.filter((m) => m.season === this.s.season && m.round !== null && m.reason !== 'injury' && m.to && ids.has(m.to)).length;
    return Math.ceil(cars / 10) - used;
  }

  private changes(teams: MarketTeam[]): void {
    const { pressure } = this.s.inSeason;
    const step = (id: string) => pressure[id]?.step ?? 0;
    const seats = teams.flatMap((team) => team.seats.map((seat) => ({ team, seat }))).sort((a, b) => step(b.seat.id) - step(a.seat.id) || (a.seat.id < b.seat.id ? -1 : 1));
    for (const { team, seat } of seats) {
      this.answerApproach(seat);
      const keep = this.take('keep', (d) => d.seat === seat.id);
      if (keep && !pressure[seat.id]) this.reject(keep, 'no-reason');
      const cause = this.cause(team, seat);
      if (this.replaceByPlayer(teams, team, seat, cause)) continue;
      this.press(teams, team, seat, cause, !!keep);
      this.approachByPlayer(teams, team, seat);
    }
  }

  /** One step at most: back after a good result, and on while the reason holds. */
  private press(teams: MarketTeam[], team: MarketTeam, seat: Seat, cause: Cause | null, keep: boolean): void {
    const { pressure, approaches, form } = this.s.inSeason;
    const driver = seat.driver!;
    const now: Pressure | undefined = pressure[seat.id];
    const last = form[driver]?.at(-1);
    const good = last?.round === this.report.round && last.counts && last.place >= Math.max(last.expected, last.mate?.place ?? 0);
    // Nobody is judged while they are out injured.
    if (seat.cover) return;
    if (now && good) {
      now.step = this.limits.short && now.step === 3 ? 1 : now.step - 1;
      if (now.step < 3) delete approaches[seat.id];
      if (now.step > 0) return;
      delete pressure[seat.id];
      if (now.warned) this.tell('saved-seat', [driver], [team.id], { position: last.position, was: now.reason }, 35 + 25 * this.ranks.place(driver));
      return;
    }
    if (!cause) return;
    if (!now) {
      pressure[seat.id] = { reason: cause.reason, step: 1, warned: false, spared: false };
      this.tell('rumour', [driver], [team.id], { reason: cause.reason, ...cause.facts }, 20 + 25 * this.ranks.place(driver));
      return;
    }
    now.reason = cause.reason;
    if (now.step < 3) {
      now.step = this.limits.short ? 3 : now.step + 1;
      now.warned = true;
      this.tell(now.step === 3 ? 'final-chance' : 'warning', [driver], [team.id], { reason: cause.reason, ...cause.facts }, 20 * now.step + 25 * this.ranks.place(driver));
      if (now.step === 3) this.lineUp(teams, team, seat, cause);
      return;
    }
    if (keep || !this.windowOpen() || this.room(teams) < 1) return;
    const next = this.replacement(team, seat, cause) ?? null;
    if (!next || (next.team && this.room(teams) < 2)) return;
    if (cause.reason !== 'money' && team.boss.loyalty >= this.config.midSeason.loyalBoss && !now.spared) {
      Object.assign(now, { step: 1, spared: true });
      delete approaches[seat.id];
      this.tell('saved-seat', [driver], [team.id], { reason: cause.reason, savedBy: 'boss' }, 35 + 25 * this.ranks.place(driver));
      return;
    }
    this.change(team, seat, next.driver, cause);
  }

  // --- Replacements ------------------------------------------------------------------------------

  private teamWith(driver: string): { team: MarketTeam; seat: Seat } | null {
    for (const team of this.s.teams) for (const seat of team.seats) if (seat.driver === driver) return { team, seat };
    return null;
  }

  /** What a team pays a driver for the rest of the season, or as much as it has. What their backers bring helps. */
  private wage(team: MarketTeam, driver: string): number {
    return cents(clamp(usualSalary(this.ranks.place(driver), this.config), 0, Math.max(0, team.money / this.left() + this.ranks.drivers.get(driver)!.backing)));
  }

  private says(team: MarketTeam, driver: string, salary: number): number {
    return offerScore(this.ranks, this.ranks.drivers.get(driver)!, team, { salary, status: 'equal' }, null);
  }

  /** The best driver who is free, affordable, willing and better, or the one from another team who has been asked. */
  private replacement(team: MarketTeam, seat: Seat, cause: Cause): { driver: string; team: MarketTeam | null } | undefined {
    const old = seat.driver!;
    const asked = this.s.inSeason.approaches[seat.id];
    if (asked && !this.poachProblem(team, seat, asked)) return { driver: asked, team: this.teamWith(asked)!.team };
    const backing = (id: string) => this.ranks.drivers.get(id)!.backing;
    const willing = this.free().filter((id) => this.wouldSign(team, id));
    if (cause.reason === 'money' && team.money < 0) {
      // Money first: whoever brings the most.
      const paying = willing.filter((id) => backing(id) > backing(old));
      const best = paying.sort((a, b) => backing(b) - backing(a) || this.worth(team, b) - this.worth(team, a) || (a < b ? -1 : 1))[0];
      return best ? { driver: best, team: null } : undefined;
    }
    // Better than they have been driving.
    const best = this.bestOf(team, willing);
    return best && this.worth(team, best) > this.worth(team, old) - cause.gap + this.config.midSeason.better ? { driver: best, team: null } : undefined;
  }

  /** How good a team is to race for. */
  private quality = (team: MarketTeam) => this.ranks.appeal(team);

  /** Why a team can't take this driver from another one, or null. */
  private poachProblem(team: MarketTeam, seat: Seat, driver: string): RejectReason | null {
    const contract = this.contracts.get(driver);
    const at = this.teamWith(driver);
    if (!contract || !at || at.team === team) return 'no-such-driver';
    if (at.seat.cover || this.moved.has(driver) || contract.holder.type === 'manufacturer') return 'driver-not-free';
    if (this.quality(team) <= this.quality(at.team)) return 'driver-says-no';
    if (contract.buyout > team.money) return 'no-money';
    // Somebody has to take the seat they leave.
    return this.free().some((id) => id !== seat.driver) ? null : 'driver-not-free';
  }

  /** Ask a driver of a lesser team, if that is clearly better than anyone who is free. */
  private lineUp(teams: MarketTeam[], team: MarketTeam, seat: Seat, cause: Cause): void {
    if (cause.reason === 'money' || this.s.inSeason.approaches[seat.id]) return;
    const free = this.bestOf(team, this.free());
    const least = Math.max(this.worth(team, seat.driver!) - cause.gap + this.config.midSeason.better, free ? this.worth(team, free) + 0.1 : 0);
    const asked = new Set(Object.values(this.s.inSeason.approaches));
    const drivers = teams.flatMap((t) => t.seats.map((x) => x.driver!)).filter((id) => {
      if (asked.has(id) || this.worth(team, id) <= least || this.poachProblem(team, seat, id)) return false;
      return this.wouldCome(team, id);
    });
    const best = this.bestOf(team, drivers);
    if (best) this.ask(team, seat, best);
  }

  /** Would a driver leave their team for this one, for the same salary? */
  private wouldCome(team: MarketTeam, driver: string): boolean {
    const contract = this.contracts.get(driver)!;
    const from = this.teamWith(driver)!.team;
    return this.says(team, driver, contract.salary) > offerScore(this.ranks, this.ranks.drivers.get(driver)!, from, contract, from.id);
  }

  private wouldSign(team: MarketTeam, driver: string): boolean {
    return this.says(team, driver, this.wage(team, driver)) >= leastScore(this.ranks, driver, this.config.bidRounds);
  }

  private ask(team: MarketTeam, seat: Seat, driver: string): void {
    this.s.inSeason.approaches[seat.id] = driver;
    this.tell('rumour', [driver], [team.id, this.teamWith(driver)!.team.id], { reason: 'poached', seat: seat.id }, 30 + 35 * this.ranks.place(driver));
  }

  /** The driver who has been asked says yes or no. Without an answer it is yes: the AI only asks those who want to. */
  private answerApproach(seat: Seat): void {
    const { approaches } = this.s.inSeason;
    const driver = approaches[seat.id];
    if (!driver) return;
    const answer = this.take('answer', (d) => d.driver === driver && (d.seat === seat.id || d.seat === null));
    if (answer?.seat === null) delete approaches[seat.id];
  }

  private approachByPlayer(teams: MarketTeam[], team: MarketTeam, seat: Seat): void {
    const wish = this.take('approach', (d) => d.seat === seat.id);
    if (!wish) return;
    const at = this.teamWith(wish.driver);
    const { pressure, approaches } = this.s.inSeason;
    const problem: RejectReason | null =
      !at || !teams.includes(at.team)
        ? 'no-such-driver'
        : !pressure[seat.id]
          ? 'no-reason'
          : Object.values(approaches).includes(wish.driver)
            ? 'already-decided'
            : (this.poachProblem(team, seat, wish.driver) ?? (this.wouldCome(team, wish.driver) ? null : 'driver-says-no'));
    if (problem) this.reject(wish, problem);
    else this.ask(team, seat, wish.driver);
  }

  /** A player can change the driver as soon as there is a reason, and only then. */
  private replaceByPlayer(teams: MarketTeam[], team: MarketTeam, seat: Seat, cause: Cause | null): boolean {
    const wish = this.take('replace', (d) => d.seat === seat.id);
    if (!wish) return false;
    const poach = this.contracts.has(wish.driver);
    const problem: RejectReason | null = !this.ranks.drivers.has(wish.driver)
      ? 'no-such-driver'
      : !cause
        ? 'no-reason'
        : !this.windowOpen()
          ? 'closed'
          : this.room(teams) < (poach ? 2 : 1)
            ? 'too-many-changes'
            : poach
              ? this.s.inSeason.approaches[seat.id] !== wish.driver
                ? 'not-asked-before'
                : this.poachProblem(team, seat, wish.driver)
              : !this.free().includes(wish.driver)
                ? 'driver-not-free'
                : this.wouldSign(team, wish.driver)
                  ? null
                  : 'driver-says-no';
    if (problem) {
      this.reject(wish, problem);
      return false;
    }
    this.change(team, seat, wish.driver, cause!);
    return true;
  }

  private change(team: MarketTeam, seat: Seat, next: string, cause: Cause): void {
    const old = seat.driver!;
    const facts = { ...cause.facts };
    const from = this.teamWith(next);
    this.dismiss(team, seat, cause.reason, facts);
    if (!from) {
      this.hire(team, seat, next, cause.reason, { replaces: old }, null);
      return;
    }
    // Bought out. Their own team then takes a free agent, so the chain ends there.
    const { buyout } = this.contracts.get(next)!;
    team.money = cents(team.money - buyout);
    from.team.money = cents(from.team.money + buyout);
    this.drop(from.seat);
    this.hire(team, seat, next, 'poached', { replaces: old, buyout }, from.team.id);
    this.hire(from.team, from.seat, this.bestOf(from.team, this.free())!, 'poached', { replaces: next, by: team.id }, null);
  }

  /** The seat is empty, and nothing that was said about its driver counts any more. */
  private drop(seat: Seat): void {
    const { inSeason } = this.s;
    const driver = seat.driver!;
    this.s.contracts.splice(this.s.contracts.indexOf(this.contracts.get(driver)!), 1);
    this.contracts.delete(driver);
    this.moved.add(driver);
    delete inSeason.pressure[seat.id];
    delete inSeason.approaches[seat.id];
    delete inSeason.newcomers[driver];
    delete inSeason.broken[driver];
    delete inSeason.unbacked[driver];
    for (const [id, asked] of Object.entries(inSeason.approaches)) if (asked === driver) delete inSeason.approaches[id];
    seat.driver = null;
    this.freeNow = null;
  }

  private dismiss(team: MarketTeam, seat: Seat, reason: MidSeasonReason, facts: Facts): void {
    const driver = seat.driver!;
    this.tell('sacked', [driver], [team.id], { reason, ...facts }, 50 + 45 * this.ranks.place(driver));
    this.move(driver, team.id, null, reason, facts);
    this.drop(seat);
  }

  /** For the rest of the season. Next year is for the off-season. */
  private hire(team: MarketTeam, seat: Seat, driver: string, reason: MidSeasonReason, facts: Facts, from: string | null): void {
    const { s } = this;
    const salary = this.wage(team, driver);
    const def = this.ranks.drivers.get(driver)!;
    const maker = team.kind === 'factory' ? team.manufacturer : null;
    const contract: Contract = {
      driver,
      ...(maker ? { holder: { type: 'manufacturer', id: maker }, placedAt: team.id } : { holder: { type: 'team', id: team.id } }),
      from: s.season,
      until: s.season,
      salary,
      buyout: cents(salary * this.config.buyout),
      status: 'equal',
    };
    s.contracts.push(contract);
    this.contracts.set(driver, contract);
    team.money = cents(team.money + (def.backing - salary) * this.left());
    seat.driver = driver;
    this.freeNow = null;
    this.moved.add(driver);
    this.join(driver);
    this.move(driver, from, team.id, reason, facts);
    this.tell(from && reason === 'poached' ? 'poached' : 'signed', [driver], from && from !== team.id ? [team.id, from] : [team.id], { reason, ...facts }, 40 + 50 * this.ranks.place(driver));
  }

  /** New to the team: they have to adapt, and what they did elsewhere isn't held against them. */
  private join(driver: string): void {
    const { newcomers, form } = this.s.inSeason;
    // A stand-in who gets the seat for good is no newcomer.
    if (driver in newcomers) return;
    newcomers[driver] = 0;
    form[driver] = [];
  }

  private move(driver: string, from: string | null, to: string | null, reason: MidSeasonReason, facts: Facts): void {
    this.s.moves.push({ season: this.s.season, round: this.report.round, driver, from, to, reason, facts });
  }

  private tell(type: NewsType, drivers: string[], teams: string[], facts: Facts, importance: number): void {
    const { round } = this.report;
    this.news.push({ id: `s${this.s.season}-r${round}-${type}-${drivers[0]}-${facts.seat ?? teams[0]}`, season: this.s.season, round, type, drivers, teams, facts, importance: Math.round(clamp(importance, 0, 100)) });
  }
}
