/** Plays made-up series and checks everything that must always hold. Used by the tests and by market-check. */
import { entryEffects, marketProblems, OIL_TYPES, partnerProblems, startOffSeason, stepOffSeason, type MarketState, type OffSeasonPhase, type OilType } from '../../src/market.ts';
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
  /** Customer teams, how many deals ended, and how many teams changed manufacturer. */
  customers: number;
  deals: number;
  swaps: number;
  /** Factory drivers at customer teams, those called back, and how many of those got a seat again. */
  placed: number;
  recalled: number;
  rescued: number;
  /** Titles won, and seasons raced, by teams with each type of oil partner. */
  titles: Record<OilType, number>;
  raced: Record<OilType, number>;
}

const noTypes = () => Object.fromEntries(Object.keys(OIL_TYPES).map((type) => [type, 0])) as Record<OilType, number>;

export const noCounts = (): Counts => ({ offSeasons: 0, drivers: 0, changedTeam: 0, lostSeat: 0, open: 0, filled: 0, accepted: 0, rejected: 0, teams: 0, broke: 0, customers: 0, deals: 0, swaps: 0, placed: 0, recalled: 0, rescued: 0, titles: noTypes(), raced: noTypes() });

export function add(to: Counts, more: Counts): void {
  for (const [key, value] of Object.entries(more)) {
    if (typeof value === 'number') (to as unknown as Record<string, number>)[key]! += value;
    else for (const [type, n] of Object.entries(value as Record<OilType, number>)) to[key as 'titles' | 'raced'][type as OilType] += n;
  }
}

const NEXT: Record<OffSeasonPhase, (OffSeasonPhase | null)[]> = {
  manufacturers: ['partners'],
  partners: ['place'],
  place: ['place-answers'],
  'place-answers': ['retain'],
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
  const start = [...marketProblems(series.state), ...partnerProblems(series.state, config)];
  if (start.length) fail(start.join('; '));

  for (let i = 0; i < seasons; i++) {
    series.finishSeason();
    const ended = freeze(series.state);
    const before = seatsOf(ended);
    const oilOf = (s: MarketState, partner: string) => s.oilPartners.find((p) => p.id === partner)!;
    for (const t of ended.teams) {
      const { type } = oilOf(ended, t.oil.partner);
      counts.raced[type]++;
      if (ended.standings.some((table) => table[0] === t.id)) counts.titles[type]++;
      const e = entryEffects(ended, t.id, config);
      if (e.pace < 0.995 || e.pace > 1.003 || (!config.effects.pace && e.pace !== 1)) fail(`${t.id} has pace ${e.pace}`);
      if (e.fuelBurn < 0.97 || e.fuelBurn > 1 || (!config.effects.fuel && e.fuelBurn !== 1)) fail(`${t.id} has fuel burn ${e.fuelBurn}`);
      if (e.engineRisk !== (config.effects.reliability ? OIL_TYPES[type].engineRisk : 1)) fail(`${t.id} has engine risk ${e.engineRisk}`);
    }
    series.state = freeze(startOffSeason(ended, config));
    same(startOffSeason(ended, config), series.state, 'startOffSeason gave two results');
    counts.open += series.state.teams.flatMap((t) => t.seats).filter((x) => x.driver === null).length;

    const news = new Set<string>();
    const recalled = new Set<string>();
    for (let steps = 0; series.state.offSeason; steps++) {
      if (steps > 2 * config.bidRounds + 7) fail('the off-season never ends');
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
      const holders = new Map(s.contracts.map((c) => [c.driver, c.holder]));
      for (const [driver, team] of seatsOf(s)) {
        const to = signed.get(driver);
        if (to === team) continue;
        const holder = holders.get(driver)!;
        const old = s.teams.find((t) => t.id === team)!;
        const next = step.state.teams.find((t) => t.id === (to ?? team))!;
        const called = phase === 'manufacturers' && !to && next.manufacturer !== old.manufacturer;
        const promoted = phase === 'place' && old.kind === 'customer' && next.kind === 'factory' && next.manufacturer === holder.id;
        if (holder.type !== 'manufacturer' || !(called || promoted)) fail(`${driver} lost a seat they had signed for`);
      }
      if (phase !== 'manufacturers') same(step.state.teams.map((t) => t.manufacturer), s.teams.map((t) => t.manufacturer), `a manufacturer changed in ${phase}`);
      if (phase === 'fill') counts.filled += s.teams.flatMap((t) => t.seats).filter((x) => x.driver === null).length;
      for (const item of step.news) {
        if (news.has(item.id)) fail(`two news items are called ${item.id}`);
        news.add(item.id);
        if (item.importance < 0 || item.importance > 100) fail(`importance ${item.importance}`);
      }
      if (phase === 'manufacturers') {
        const back = Object.keys(step.state.offSeason!.recalled);
        same(step.news.filter((n) => n.type === 'factory-recall').flatMap((n) => n.drivers).sort(), back.sort(), 'the news about drivers called back is not true');
        for (const id of back) recalled.add(id);
      }
      if (phase !== 'partners') same(step.state.teams.map((t) => t.oil), s.teams.map((t) => t.oil), `an oil partner changed in ${phase}`);
      counts.rejected += step.rejected.length;
      counts.accepted += decisions.length - step.rejected.length;
      series.state = step.state;
    }

    const s = series.state;
    // Every team paid its cars and its own drivers, and nothing else.
    const contracts = new Map(s.contracts.map((c) => [c.driver, c]));
    const drivers = new Map(s.drivers.map((d) => [d.id, d]));
    const teams = new Map(ended.teams.map((t) => [t.id, t]));
    for (const team of s.teams) {
      const old = teams.get(team.id)!;
      const table = ended.standings.find((t) => t.includes(team.id))!;
      const { first, last } = config.prize;
      const prize = team.seats.length * (first + ((last - first) * table.indexOf(team.id)) / (table.length - 1));
      const price = team.kind === 'customer' ? s.manufacturers.find((m) => m.id === team.manufacturer)!.price : 0;
      const wages = team.seats.reduce((sum, x) => {
        const c = contracts.get(x.driver!)!;
        return sum + (team.kind === 'customer' && c.holder.type === 'manufacturer' ? 0 : c.salary) - drivers.get(x.driver!)!.backing;
      }, 0);
      const partner = oilOf(s, team.oil.partner);
      const oil = partner.cash * OIL_TYPES[partner.type].cash * team.seats.length;
      if (Math.abs(old.money + prize - price - wages + oil - team.money) > 0.1) fail(`${team.id} has ${team.money}, not ${old.money + prize - price - wages + oil}`);

      if (team.oil.partner !== old.oil.partner && old.oil.until > ended.season) fail(`${team.id} left an oil deal that still ran`);
      if (old.oil.until > ended.season) same(team.oil, old.oil, `${team.id} has another oil deal`);
      else if (team.oil.until < s.season || team.oil.until >= s.season + config.oil.maxSeasons) fail(`${team.id}'s oil deal has a wrong length`);
      if (config.tyres.rule !== 'single' || team.tyre !== config.tyres.supplier) fail(`${team.id} is on ${team.tyre} tyres`);
      const swapped = team.manufacturer !== old.manufacturer;
      if (swapped && old.kind === 'factory') fail(`${team.id} is a factory team and changed manufacturer`);
      if (swapped && old.manufacturerUntil > ended.season) fail(`${team.id} left a deal that still ran`);
      if (team.kind !== old.kind) fail(`${team.id} is no longer a ${old.kind} team`);
      const knows = swapped ? 0.4 : Math.min(1, old.setupKnowledge + 0.3);
      if (Math.abs(team.setupKnowledge - knows) > 1e-9) fail(`${team.id} knows ${team.setupKnowledge} about its cars, not ${knows}`);
      if (team.kind === 'customer') {
        counts.customers++;
        if (old.manufacturerUntil <= ended.season) counts.deals++;
        if (swapped) counts.swaps++;
      }
      for (const x of team.seats) if (team.kind === 'customer' && contracts.get(x.driver!)!.holder.type === 'manufacturer') counts.placed++;
    }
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
    counts.recalled += recalled.size;
    for (const id of recalled) if (after.has(id)) counts.rescued++;
    counts.offSeasons++;
    counts.teams += s.teams.length;
    counts.broke += s.teams.filter((t) => t.money < 0).length;
  }
  return counts;
}
