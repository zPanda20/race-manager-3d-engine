import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import type { RaceEvent } from '../src/index.ts';
import { afterRound, crashesFrom, DEFAULT_MARKET, entryEffects, type MarketDecision, type MarketNews, type MarketState, type RaceReport, type RejectedDecision } from '../src/market.ts';
import { MadeUpSeries, SHAPES } from './fixtures/marketSeries.ts';

const gt = SHAPES[2]!;

const contractIn = (state: MarketState, id: string) => state.contracts.find((c) => c.driver === id)!;

/** A season of one championship where the test says what happens. */
class Season {
  state: MarketState;
  round = 0;
  news: MarketNews[] = [];
  rejected: RejectedDecision[] = [];
  readonly rounds: number;
  /** The team it is about, whose first driver is the worse one, and has the least patient boss. */
  readonly team: string;
  readonly driver: string;
  readonly mate: string;
  readonly seat: string;

  constructor(rounds = 16, boss = { ambition: 50, patience: 0, loyalty: 0, risk: 50 }) {
    this.rounds = rounds;
    this.state = new MadeUpSeries(gt, 5).state;
    for (const t of this.state.teams) t.money = 50;
    for (const d of this.state.drivers) d.backing = 0;
    const team = this.state.teams[0]!;
    Object.assign(team.boss, boss);
    this.team = team.id;
    [this.driver, this.mate] = team.seats.map((x) => x.driver!) as [string, string];
    this.seat = team.seats[0]!.id;
    this.rate(this.driver, 1);
    this.rate(this.mate, 99);
  }

  rate(id: string, overall: number): void {
    this.state.drivers.find((d) => d.id === id)!.overall = overall;
  }

  teamNow = () => this.state.teams.find((t) => t.id === this.team)!;
  free = () => this.state.drivers.filter((d) => !this.state.contracts.some((c) => c.driver === d.id)).map((d) => d.id);

  /** `last` and `first`: drivers who finish there. The others finish in the order of the teams. */
  race({ first = [this.mate], last = [this.driver], decisions = [], ...race }: { first?: string[]; last?: string[]; decisions?: MarketDecision[]; retired?: 'own-fault' | 'not-their-fault' } & Partial<RaceReport> = {}): this {
    const seats = this.state.teams.flatMap((t) => t.seats.map((x) => ({ seat: x.id, driver: x.cover ?? x.driver! })));
    const at = (d: string) => (first.includes(d) ? 0 : last.includes(d) ? 2 : 1);
    seats.sort((a, b) => at(a.driver) - at(b.driver));
    const results = seats.map((s, i) => ({ ...s, points: Math.max(0, 10 - i), ...(race.retired && last.includes(s.driver) && { retired: race.retired }) }));
    const step = afterRound(this.state, { round: ++this.round, rounds: this.rounds, races: [{ results, crashes: race.crashes ?? [], teamOrders: race.teamOrders ?? [] }] }, decisions, DEFAULT_MARKET);
    this.state = step.state;
    this.news.push(...step.news);
    this.rejected = step.rejected;
    return this;
  }

  /** What was said about a driver, and after which round. */
  said = (driver = this.driver) => this.news.filter((n) => n.drivers[0] === driver).map((n) => `${n.type} ${n.round}`);
}

test('a driver who is far behind goes one step at a time, and everyone sees it coming', () => {
  const s = new Season();
  while (s.round < 6) s.race();
  assert.deepEqual(s.said(), ['rumour 3', 'warning 4', 'final-chance 5', 'sacked 6']);
  const next = s.teamNow().seats[0]!.driver!;
  assert.notEqual(next, s.driver);
  const [left] = s.state.moves.filter((m) => m.driver === s.driver).slice(-1);
  assert.deepEqual(left, { season: 1, round: 6, driver: s.driver, from: s.team, to: null, reason: 'results', facts: { races: 5, points: 0, position: 30, matePosition: 1 } });
  const contract = s.state.contracts.find((c) => c.driver === next)!;
  assert.deepEqual([contract.until, s.state.contracts.some((c) => c.driver === s.driver)], [1, false]);
});

test('a good result takes a driver one step back, and in the end off the list', () => {
  const s = new Season();
  while (s.round < 4) s.race();
  assert.equal(s.state.inSeason!.pressure[s.seat]!.step, 2);
  const good = { first: [s.driver], last: [] };
  s.race(good);
  assert.equal(s.state.inSeason!.pressure[s.seat]!.step, 1);
  s.race(good);
  assert.deepEqual(s.said().slice(-1), ['saved-seat 6']);
  assert.equal(s.teamNow().seats[0]!.driver, s.driver);
});

test('only a fault of their own counts against a driver, and a car that is as slow as the result excuses them', () => {
  const unlucky = new Season();
  while (unlucky.round < 8) unlucky.race({ retired: 'not-their-fault' });
  assert.deepEqual(unlucky.said(), []);
  const own = new Season();
  while (own.round < 3) own.race({ retired: 'own-fault' });
  assert.deepEqual(own.said(), ['rumour 3']);
  // Last in the slowest car: the teammate did wonders.
  const slow = new Season(16, { ambition: 50, patience: 100, loyalty: 0, risk: 50 });
  for (const m of slow.state.manufacturers) m.carLevel = m.id === slow.teamNow().manufacturer ? 1 : 90;
  while (slow.round < 8) slow.race();
  assert.deepEqual(slow.said(), []);
  // Both last: it's the car.
  const together = new Season();
  while (together.round < 8) together.race({ first: [], last: [together.driver, together.mate] });
  assert.deepEqual(together.said(), []);
});

test('nobody goes in the first quarter or the last eighth, and in a short season it is quicker', () => {
  const early = new Season(40);
  while (early.round < 9) early.race();
  assert.ok(early.said().includes('final-chance 5') && !early.said().some((x) => x.startsWith('sacked')));
  early.race();
  assert.ok(early.said().includes('sacked 10'));

  const late = new Season(16);
  while (late.round < 10) late.race({ first: [late.driver], last: [] });
  while (late.round < 16) late.race();
  assert.ok(late.said().some((x) => x.startsWith('final-chance')) && !late.said().some((x) => x.startsWith('sacked')), late.said().join());

  const short = new Season(7);
  while (short.round < 5) short.race();
  assert.deepEqual(short.said(), ['rumour 2', 'final-chance 3', 'sacked 4']);

  const tiny = new Season(4);
  while (tiny.round < 4) tiny.race();
  assert.deepEqual(tiny.news, []);
});

test('a loyal boss lets a driver stay once', () => {
  const s = new Season(24, { ambition: 50, patience: 0, loyalty: 100, risk: 50 });
  while (s.round < 6) s.race();
  assert.deepEqual(s.said().slice(-1), ['saved-seat 6']);
  while (s.round < 10) s.race();
  assert.ok(s.said().some((x) => x.startsWith('sacked')), s.said().join());
});

test('a hard crash rules a driver out for 1 to 4 rounds, a reserve stands in, and they get their seat back', () => {
  for (const [speed, out] of [[29.9, 0], [30, 1], [36, 2], [200, 4]] as const) {
    const s = new Season(16, { ambition: 50, patience: 100, loyalty: 100, risk: 50 });
    s.race({ crashes: [{ drivers: [s.mate], speed: 5 }, { drivers: [s.mate, s.driver], speed: 6 }, { drivers: [s.mate], speed }] });
    const seat = () => s.teamNow().seats[1]!;
    if (!out) {
      assert.equal(seat().cover, undefined);
      continue;
    }
    const reserve = seat().cover!;
    assert.ok(s.free().includes(reserve) && seat().driver === s.mate, 'the injured driver keeps the contract');
    assert.equal(s.news[0]!.type, 'injured');
    assert.deepEqual([s.news[0]!.facts.rounds, s.news[0]!.facts.cover], [out, reserve]);
    for (let i = 0; i < out; i++) {
      assert.equal(seat().cover, reserve, `round ${s.round} after ${speed}`);
      s.race({ first: [], last: [] });
    }
    assert.equal(seat().cover, undefined, `back after ${out}`);
    assert.ok(s.said(s.mate).includes(`returned ${1 + out}`));
  }
});

test('a reserve who did clearly better keeps the seat, unless the boss is loyal', () => {
  for (const [loyalty, keeps] of [[0, true], [100, false]] as const) {
    const s = new Season(16, { ambition: 50, patience: 100, loyalty, risk: 50 });
    s.race({ first: [] }).race({ first: [] }).race({ first: [] }).race({ first: [], crashes: [{ drivers: [s.driver], speed: 200 }] });
    const reserve = s.teamNow().seats[0]!.cover!;
    while (s.round < 8) s.race({ first: [reserve], last: [] });
    assert.equal(s.teamNow().seats[0]!.driver, keeps ? reserve : s.driver);
    if (keeps) assert.deepEqual([s.state.moves.at(-1)!.reason, s.state.inSeason!.newcomers[reserve]], ['results', 4], 'and is no newcomer');
  }
});

test('a player can choose the reserve, and without any reserve nobody is ruled out', () => {
  const s = new Season();
  const crash = [{ drivers: [s.driver], speed: 60 }];
  const choice = s.free().at(-1)!;
  s.race({ crashes: crash, decisions: [{ type: 'cover', seat: s.seat, driver: choice }, { type: 'cover', seat: `${s.team}/2`, driver: choice }] });
  assert.equal(s.teamNow().seats[0]!.cover, choice);
  assert.deepEqual(s.rejected.map((r) => r.reason), ['not-injured']);
  const alone = new Season();
  const free = new Set(alone.free());
  alone.state.drivers = alone.state.drivers.filter((d) => !free.has(d.id));
  alone.race({ crashes: [{ drivers: [alone.driver], speed: 60 }] });
  assert.equal(alone.teamNow().seats[0]!.cover, undefined);
});

test('someone new to a team needs three races to adapt', () => {
  const s = new Season();
  const config = { ...DEFAULT_MARKET, effects: { pace: true, reliability: false, fuel: false } };
  const pace = () => entryEffects(s.state, s.seat, config).pace;
  const before = pace();
  while (s.round < 6) s.race();
  const lost = [pace() / before];
  for (let i = 0; i < 3; i++) lost.push((s.race({ first: [], last: [] }), pace() / before));
  // The clamp at 0.995 doesn't get in the way for this team.
  assert.deepEqual(lost.map((x) => Math.round(x * 10000) / 10000), [0.997, 0.998, 0.999, 1]);
});

test('teammates who keep crashing into each other, and a broken promise, put a seat in danger', () => {
  const s = new Season();
  const clash = { first: [], last: [], crashes: [{ drivers: [s.driver, s.mate], speed: 8 }] };
  s.race(clash);
  assert.deepEqual(s.news, []);
  s.race(clash);
  const [danger] = s.news as MarketNews[];
  assert.deepEqual([danger!.drivers, danger!.facts.reason, danger!.facts.crashes], [[s.driver], 'fallout', 2]);

  const promised = new Season();
  const contract = (id: string) => promised.state.contracts.find((c) => c.driver === id)!;
  contract(promised.mate).status = 'lead';
  contract(promised.driver).status = 'support';
  promised.race({ first: [], last: [], teamOrders: [{ favoured: promised.mate, over: promised.driver }] });
  assert.deepEqual(promised.news, [], 'a support driver makes way');
  promised.race({ first: [], last: [], teamOrders: [{ favoured: promised.driver, over: promised.mate }] });
  const [broken] = promised.news as MarketNews[];
  assert.deepEqual([broken!.drivers, broken!.facts.brokenPromise], [[promised.mate], 'lead']);
});

test("backers leave a driver who doesn't score, and a team without money looks for a driver who brings some", () => {
  const s = new Season();
  const paying = () => s.state.drivers.find((d) => d.id === s.driver)!;
  paying().backing = 8;
  while (s.round < 4) s.race({ first: [], last: [s.driver] });
  assert.equal(paying().backing, 8);
  const before = s.teamNow().money;
  s.race({ first: [], last: [s.driver] });
  assert.equal(paying().backing, 0);
  assert.equal(s.teamNow().money, before - 5.5, 'the rest of the season: 11 of 16 rounds');

  const poor = new Season();
  const rich = poor.free()[0]!;
  poor.state.drivers.find((d) => d.id === rich)!.backing = 40;
  poor.teamNow().money = -1;
  while (poor.round < 5 && !poor.free().includes(poor.driver)) poor.race({ last: [] });
  assert.deepEqual([poor.state.moves.at(-1)!.driver, poor.state.moves.at(-1)!.reason], [rich, 'money']);
  assert.ok(poor.teamNow().money > 0);
});

test('a player needs a reason too, and has to ask a driver of another team first', () => {
  const s = new Season();
  const [reserve] = s.free() as [string];
  const replace = (driver: string): MarketDecision => ({ type: 'replace', seat: s.seat, driver });
  const why = (): string[] => s.rejected.map((r) => r.reason);
  s.race({ first: [], last: [], decisions: [replace(reserve)] });
  assert.deepEqual(why(), ['no-reason']);
  s.race().race();
  s.race({ decisions: [replace('nobody')] });
  assert.deepEqual(why(), ['no-such-driver']);

  // Somebody from the worst team: this one has to be the better place to be.
  const other = s.state.teams.at(-1)!;
  const star = other.seats[0]!.driver!;
  const contract = s.state.contracts.find((c) => c.driver === star)!;
  Object.assign(contract, { holder: { type: 'team', id: other.id }, buyout: 3, salary: 1 });
  delete contract.placedAt;
  Object.assign(other, { kind: 'customer' });
  s.state.inSeason!.previous = [s.state.teams.map((t) => t.id)];
  for (const m of s.state.manufacturers) m.carLevel = m.id === s.teamNow().manufacturer ? 100 : 50;
  s.race({ decisions: [replace(star), { type: 'keep', seat: s.seat }] });
  assert.deepEqual(why(), ['not-asked-before']);
  delete s.state.inSeason!.approaches[s.seat];
  const rich = structuredClone(s.state);
  contractIn(rich, star).buyout = 1000;
  const ask: MarketDecision[] = [{ type: 'approach', seat: s.seat, driver: star }, { type: 'keep', seat: s.seat }];
  const now = s.state;
  s.state = rich;
  s.race({ decisions: ask });
  assert.deepEqual(why(), ['no-money']);
  s.state = now;
  s.round--;
  s.race({ decisions: ask });
  assert.deepEqual([why(), s.state.inSeason!.approaches[s.seat]], [[], star]);
  // A driver who does well again has nobody lined up behind them.
  const again = structuredClone(s.state);
  const saved = s.state;
  s.state = again;
  s.race({ first: [s.driver], last: [] });
  assert.deepEqual(s.state.inSeason!.approaches, {});
  s.state = saved;
  s.round--;
  const money = () => [s.teamNow(), s.state.teams.at(-1)!].map((t) => t.money);
  const [mine, theirs] = money();
  s.race({ decisions: [replace(star)] });
  assert.deepEqual(why(), []);
  assert.equal(s.teamNow().seats[0]!.driver, star);
  const wage = (id: string) => s.state.contracts.find((c) => c.driver === id)!.salary * (1 - 7 / 16);
  const next = s.state.teams.at(-1)!.seats[0]!.driver!;
  const after = money();
  assert.ok(Math.abs(after[0]! - (mine! - 3 - wage(star))) < 0.02 && Math.abs(after[1]! - (theirs! + 3 - wage(next))) < 0.02, 'the buyout is paid, and both new salaries');
  assert.deepEqual(s.state.moves.slice(-3).map((m) => [m.reason, m.from, m.to]), [['results', s.team, null], ['poached', other.id, s.team], ['poached', null, other.id]]);
});

test('a player who keeps a driver keeps them, and a driver who has been asked can say no', () => {
  const s = new Season();
  while (s.round < 12) s.race({ decisions: [{ type: 'keep', seat: s.seat }] });
  assert.equal(s.teamNow().seats[0]!.driver, s.driver);
  const asked = new Season();
  while (asked.round < 5) asked.race();
  const star = asked.state.teams.at(-1)!.seats[0]!.driver!;
  asked.state.inSeason!.approaches[asked.seat] = star;
  asked.race({ decisions: [{ type: 'answer', driver: star, seat: null }] });
  assert.deepEqual(asked.rejected, []);
  assert.equal(asked.state.teams.at(-1)!.seats[0]!.driver, star);
});

test("a round that can't be right is refused", () => {
  const s = new Season();
  const seat = { seat: s.seat, driver: s.driver, points: 0 };
  const play = (results: RaceReport['results'], round = 1, crashes: RaceReport['crashes'] = []) => () => afterRound(s.state, { round, rounds: 16, races: [{ results, crashes }] }, [], DEFAULT_MARKET);
  assert.doesNotThrow(play([seat]));
  assert.throws(play([{ ...seat, driver: s.mate }]), /doesn't race for/);
  assert.throws(play([{ ...seat, seat: 'nowhere' }]), /no seat "nowhere"/);
  assert.throws(play([seat, seat]), /twice/);
  assert.throws(play([seat], 17), /no round 17 of 16/);
  assert.throws(play([seat], 1, [{ drivers: ['nobody'], speed: 9 }]), /a crash of nobody/);
  s.state = play([seat])().state;
  assert.throws(play([seat]), /has raced round 1 already/);
});

test("the engine's own events become crashes", () => {
  const events: RaceEvent[] = [
    { tick: 60, t: 1, type: 'contact', cars: [0, 2], value: 7 },
    { tick: 120, t: 2, type: 'lap', cars: [1] },
    { tick: 180, t: 3, type: 'barrier', cars: [1], value: 31 },
  ];
  assert.deepEqual(crashesFrom(events, ['a', 'b', 'c']), [{ drivers: ['a', 'c'], speed: 7 }, { drivers: ['b'], speed: 31 }]);
});

test("nothing during a season can be random: its code can't reach the random numbers", () => {
  const seen = new Set<string>();
  const visit = (name: string) => {
    if (seen.has(name)) return;
    seen.add(name);
    const code = readFileSync(new URL(`../src/market/${name}`, import.meta.url), 'utf8');
    // Types are gone once it runs.
    for (const [, from] of code.replace(/import type [^;]+;/g, '').matchAll(/from '\.\/([^']+)'/g)) visit(from!);
  };
  visit('midSeason.ts');
  visit('effects.ts');
  assert.ok(seen.has('value.ts'));
  assert.deepEqual([...seen].filter((name) => ['random.ts', 'taste.ts', 'offSeason.ts'].includes(name)), []);
});
