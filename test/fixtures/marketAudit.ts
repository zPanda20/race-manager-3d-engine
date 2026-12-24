/** Plays made-up series and checks everything that must always hold. Used by the tests and by market-check. */
import { marketProblems, startOffSeason, stepOffSeason, type MarketState, type OffSeasonPhase } from '../../src/market.ts';
import { MadeUpSeries, type SeriesShape } from './marketSeries.ts';

export interface Counts {
  offSeasons: number;
  /** Drivers who raced last season and haven't retired. */
  drivers: number;
  changedTeam: number;
  lostSeat: number;
  /** Seats that were open once contracts had ended, and how many the last step had to fill. */
  open: number;
  filled: number;
  /** Seats with a player's decision that counted, and decisions turned down. */
  accepted: number;
  rejected: number;
  teams: number;
  broke: number;
}

export const noCounts = (): Counts => ({ offSeasons: 0, drivers: 0, changedTeam: 0, lostSeat: 0, open: 0, filled: 0, accepted: 0, rejected: 0, teams: 0, broke: 0 });

export function add(to: Counts, more: Counts): void {
  for (const key of Object.keys(to) as (keyof Counts)[]) to[key] += more[key];
}

const NEXT: Record<OffSeasonPhase, (OffSeasonPhase | null)[]> = {
  retain: ['retain-answers'],
  'retain-answers': ['bid', 'fill'],
  bid: ['answers'],
  answers: ['bid', 'fill'],
  fill: [null],
};

/** Any change to a frozen object throws, so nothing can quietly change the state it was given. */
function freeze<T>(value: T): T {
  if (typeof value !== 'object' || value === null || Object.isFrozen(value)) return value;
  Object.values(value).forEach(freeze);
  return Object.freeze(value);
}

const seatsOf = (s: MarketState) => new Map(s.teams.flatMap((t) => t.seats.flatMap((x) => (x.driver ? [[x.driver, t.id] as const] : []))));

/** Returns what happened. Throws at the first thing that is wrong. */
export function auditSeries(shape: SeriesShape, seed: number, seasons: number, players: boolean): Counts {
  const series = new MadeUpSeries(shape, seed);
  const { config } = shape;
  const counts = noCounts();
  const fail = (what: string): never => {
    throw new Error(`${shape.name}, seed ${seed}, season ${series.state.season}: ${what}`);
  };
  const same = (a: unknown, b: unknown, what: string) => JSON.stringify(a) === JSON.stringify(b) || fail(what);
  const start = marketProblems(series.state);
  if (start.length) fail(start.join('; '));

  for (let i = 0; i < seasons; i++) {
    series.finishSeason();
    const ended = freeze(series.state);
    const before = seatsOf(ended);
    series.state = freeze(startOffSeason(ended, config));
    same(startOffSeason(ended, config), series.state, 'startOffSeason gave two results');
    counts.open += series.state.teams.flatMap((t) => t.seats).filter((x) => x.driver === null).length;

    const news = new Set<string>();
    for (let steps = 0; series.state.offSeason; steps++) {
      if (steps > 2 * config.bidRounds + 3) fail('the off-season never ends');
      const s = series.state;
      const { phase, bidRound } = s.offSeason!;
      const decisions = players ? series.randomDecisions(8) : [];
      const step = freeze(stepOffSeason(s, decisions, config));
      const again = stepOffSeason(s, decisions, config);
      const recent = (state: MarketState) => ({ ...state, moves: state.moves.slice(ended.moves.length) });
      same({ ...again, state: recent(again.state) }, { ...step, state: recent(step.state) }, 'the same state and decisions gave two results');
      if (!NEXT[phase].includes(step.state.offSeason?.phase ?? null)) fail(`${phase} went on to ${step.state.offSeason?.phase}`);
      if (bidRound > config.bidRounds && phase !== 'fill') fail('too many rounds of bidding');
      const signed = seatsOf(step.state);
      for (const [driver, team] of seatsOf(s)) if (signed.get(driver) !== team) fail(`${driver} lost a seat they had signed for`);
      if (phase === 'fill') counts.filled += s.teams.flatMap((t) => t.seats).filter((x) => x.driver === null).length;
      for (const item of step.news) {
        if (news.has(item.id)) fail(`two news items are called ${item.id}`);
        news.add(item.id);
        if (item.importance < 0 || item.importance > 100) fail(`importance ${item.importance}`);
      }
      counts.rejected += step.rejected.length;
      counts.accepted += decisions.length - step.rejected.length;
      series.state = step.state;
    }

    const s = series.state;
    const problems = marketProblems(s);
    if (problems.length) fail(problems.join('; '));
    if (s.season !== ended.season + 1) fail('the season did not go up by one');
    same(s.teams.map((t) => t.seats.map((x) => x.id)), ended.teams.map((t) => t.seats.map((x) => x.id)), 'a seat changed its id, so its livery would be lost');
    for (const c of s.contracts) if (c.until - c.from < 0 || c.until - c.from >= config.maxSeasons) fail(`${c.driver}'s contract has a wrong length`);

    // The moves say exactly what changed, and the old ones are still there.
    same(s.moves.slice(0, ended.moves.length), ended.moves, 'an old move was changed');
    const after = seatsOf(s);
    const alive = new Set(s.drivers.map((d) => d.id));
    const moves = new Map(s.moves.slice(ended.moves.length).map((m) => [m.driver, m]));
    if (moves.size !== s.moves.length - ended.moves.length) fail('a driver moved twice');
    for (const driver of new Set([...before.keys(), ...after.keys()])) {
      const from = before.get(driver) ?? null;
      const to = after.get(driver) ?? null;
      const move = moves.get(driver);
      if (from === to ? move : !move || move.from !== from || move.to !== to || move.season !== s.season || move.round !== null) fail(`the move of ${driver} from ${from} to ${to} is not what the history says`);
      if (move && (move.reason === 'retired') !== !alive.has(driver)) fail(`${driver} is wrongly called retired`);
      if (move && (move.reason === 'released') !== (to === null && alive.has(driver))) fail(`${driver} is wrongly called released`);
      if (!from || !alive.has(driver)) continue;
      counts.drivers++;
      if (!to) counts.lostSeat++;
      else if (to !== from) counts.changedTeam++;
    }
    counts.offSeasons++;
    counts.teams += s.teams.length;
    counts.broke += s.teams.filter((t) => t.money < 0).length;
  }
  return counts;
}
