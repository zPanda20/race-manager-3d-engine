import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { test } from 'node:test';
import { DEFAULT_MARKET, marketProblems, startOffSeason, stepOffSeason, type MarketDecision, type MarketState, type Offer, type OffSeasonPhase } from '../src/market.ts';
import { auditSeries } from './fixtures/marketAudit.ts';
import { MadeUpSeries, SHAPES } from './fixtures/marketSeries.ts';

const [openWheel, rallycross, gt] = SHAPES as [(typeof SHAPES)[0], (typeof SHAPES)[0], (typeof SHAPES)[0]];

function ended(seed: number, shape = gt): MarketState {
  const series = new MadeUpSeries(shape, seed);
  series.finishSeason();
  return series.state;
}

function finish(state: MarketState): MarketState {
  while (state.offSeason) state = stepOffSeason(state, [], DEFAULT_MARKET).state;
  return state;
}

/** Every choice left to the AI, up to this phase. */
function until(phase: OffSeasonPhase, state: MarketState): MarketState {
  while (state.offSeason!.phase !== phase) state = stepOffSeason(state, [], DEFAULT_MARKET).state;
  return state;
}

/** One step, with one decision that has to count. */
function decide(state: MarketState, decision: MarketDecision): MarketState {
  const step = stepOffSeason(state, [decision], DEFAULT_MARKET);
  assert.deepEqual(step.rejected, []);
  return step.state;
}

for (const [shape, runs, seasons] of [[openWheel, 4, 15], [rallycross, 2, 4], [gt, 4, 15]] as const)
  test(`${shape.name}: what must always hold does, with and without players`, () => {
    for (let seed = 0; seed < runs; seed++) auditSeries(shape, seed, seasons, seed % 2 === 1);
  });

test('the market needs nothing from the rest of the engine, and has no chance or clock of its own', () => {
  const dir = new URL('../src/market/', import.meta.url);
  const files = ['../market.ts', ...readdirSync(dir)].map((name) => [name, readFileSync(new URL(name, dir), 'utf8')] as const);
  assert.ok(files.length > 5);
  for (const [name, code] of files) {
    for (const [, from] of code.matchAll(/from '([^']+)'/g)) assert.match(from!, name === '../market.ts' ? /^\.\/market\// : /^\.\/\w+\.ts$/, `${name} imports ${from}`);
    assert.doesNotMatch(code, /Math\.(random|pow|log|exp|sin|cos)|Date\b|performance\.|\*\*(?!\/|\s*$)\s*\w+\s*[;)]/, name);
  }
});

test('only the order of the ratings counts, so every game can bring its own scale', () => {
  const state = ended(3);
  const other = structuredClone(state);
  for (const d of other.drivers) d.overall = d.overall / 5 + 1;
  const [a, b] = [state, other].map((s) => finish(startOffSeason(s, DEFAULT_MARKET)));
  assert.deepEqual(b!.teams, a!.teams);
  assert.deepEqual(b!.contracts, a!.contracts);
});

test('a contract that still runs keeps its driver, and closing the season pays and ages', () => {
  const state = ended(4);
  const running = state.contracts.filter((c) => c.until > state.season);
  assert.ok(running.length > 0);
  const off = startOffSeason(state, DEFAULT_MARKET);
  const racing = new Set(off.teams.flatMap((t) => t.seats.map((s) => s.driver)).filter(Boolean));
  const alive = new Set(state.drivers.map((d) => d.id));
  assert.deepEqual([...racing].sort(), running.map((c) => c.driver).filter((id) => alive.has(id)).sort());
  assert.equal(off.drivers[0]!.age, state.drivers[0]!.age + 1);
  const money = (s: MarketState, id: string) => s.teams.find((t) => t.id === id)!.money;
  const table = state.standings[0]!;
  assert.equal(money(off, table[0]!) - money(state, table[0]!), 2 * DEFAULT_MARKET.prize.first);
  assert.equal(money(off, table.at(-1)!) - money(state, table.at(-1)!), 2 * DEFAULT_MARKET.prize.last);
});

test("a player's offer and a player's answer count, and the driver takes their helmet along", () => {
  const state = ended(5);
  for (const d of state.drivers) d.helmet = { shell: `#${d.id}`, band: '#fff', top: '#000' };
  let off = startOffSeason(state, DEFAULT_MARKET);
  off = until('bid', off);
  const signed = new Set(off.contracts.map((c) => c.driver));
  const team = off.teams.find((t) => t.seats.some((s) => !s.driver) && t.kind === 'customer' && t.money > 25)!;
  const seat = team.seats.find((s) => !s.driver)!.id;
  // The worst free agent there is: no AI would sign them for this.
  const driver = off.drivers.filter((d) => !signed.has(d.id)).sort((a, b) => a.overall - b.overall)[0]!.id;
  const offer: Offer = { seat, driver, salary: 2, seasons: 3, status: 'support' };
  off = decide(off, { type: 'offer', ...offer });
  assert.ok(off.offSeason!.offers.some((o) => o.seat === seat && o.driver === driver));
  off = decide(off, { type: 'answer', driver, seat });
  const next = finish(off);
  assert.equal(next.teams.find((t) => t.id === team.id)!.seats.find((s) => s.id === seat)!.driver, driver);
  const contract = next.contracts.find((c) => c.driver === driver)!;
  assert.deepEqual([contract.from, contract.until, contract.salary, contract.status], [2, 4, 2, 'support']);
  assert.equal(next.drivers.find((d) => d.id === driver)!.helmet!.shell, `#${driver}`);
});

test('a driver who turns every offer down signs nothing, and a seat without an offer stays open', () => {
  let off = until('retain-answers', startOffSeason(ended(6), DEFAULT_MARKET));
  const { driver } = off.offSeason!.offers[0]!;
  off = decide(off, { type: 'answer', driver, seat: null });
  assert.ok(!off.contracts.some((c) => c.driver === driver));
  const seat = off.teams.flatMap((t) => t.seats).find((s) => !s.driver)!.id;
  off = decide(off, { type: 'no-offer', seat });
  assert.ok(!off.offSeason!.offers.some((o) => o.seat === seat));
});

test('impossible decisions are turned down with a reason', () => {
  const start = until('retain', startOffSeason(ended(7), DEFAULT_MARKET));
  const seats = start.teams.flatMap((t) => t.seats);
  const open = seats.find((s) => !s.driver)!.id;
  const taken = seats.find((s) => s.driver)!;
  const signed = new Set(start.contracts.map((c) => c.driver));
  const mine = Object.keys(start.offSeason!.from).find((id) => start.offSeason!.from[id] === open);
  const free = start.drivers.find((d) => !signed.has(d.id) && d.id !== mine)!.id;
  const reasons = (state: MarketState, ...decisions: MarketDecision[]) => stepOffSeason(state, decisions, DEFAULT_MARKET).rejected.map((r) => r.reason);
  const offer = (more: Partial<Offer>): MarketDecision => ({ type: 'offer', seat: open, driver: free, salary: 1, seasons: 1, status: 'equal', ...more });

  assert.deepEqual(reasons(start, { type: 'answer', driver: free, seat: null }), ['wrong-phase']);
  assert.deepEqual(reasons(start, offer({})), ['not-their-driver']);
  const bid = structuredClone(start);
  bid.offSeason!.phase = 'bid';
  assert.deepEqual(reasons(bid, offer({ seat: 'nowhere/1' })), ['no-such-seat']);
  assert.deepEqual(reasons(bid, offer({ seat: taken.id })), ['seat-taken']);
  assert.deepEqual(reasons(bid, offer({ driver: 'nobody' })), ['no-such-driver']);
  assert.deepEqual(reasons(bid, offer({ driver: taken.driver! })), ['driver-not-free']);
  for (const bad of [{ seasons: 0 }, { seasons: 4 }, { seasons: 1.5 }, { salary: -1 }, { salary: NaN }, { status: 'boss' as never }]) assert.deepEqual(reasons(bid, offer(bad)), ['bad-contract']);
  assert.deepEqual(reasons(bid, offer({ salary: 1e6 })), ['no-money']);
  assert.deepEqual(reasons(bid, { type: 'no-offer', seat: open }, offer({})), ['already-decided']);
  const answers = stepOffSeason(bid, [offer({})], DEFAULT_MARKET).state;
  assert.deepEqual(reasons(answers, { type: 'answer', driver: free, seat: taken.id }), ['no-such-offer']);
  assert.deepEqual(reasons(answers, offer({})), ['wrong-phase']);

  // Two lead drivers in one team.
  const both = structuredClone(bid);
  const team = both.teams[0]!;
  both.contracts = both.contracts.filter((c) => !team.seats.some((s) => s.driver === c.driver));
  for (const s of team.seats) s.driver = null;
  const two = both.drivers.filter((d) => !both.contracts.some((c) => c.driver === d.id)).slice(0, 2);
  const leads = two.map((d, i) => offer({ seat: team.seats[i]!.id, driver: d.id, status: 'lead' }));
  assert.deepEqual(reasons(both, ...leads), ['two-leads']);
});

test('a market that is wrong is refused before it does any harm', () => {
  const state = ended(8);
  assert.deepEqual(marketProblems(state).filter((p) => !p.includes('unknown driver')), []);
  assert.throws(() => startOffSeason({ ...state, standings: [] }, DEFAULT_MARKET), /every team exactly once/);
  const twice = structuredClone(state);
  twice.teams[1]!.seats[0]!.driver = twice.teams[0]!.seats[0]!.driver;
  assert.throws(() => startOffSeason(twice, DEFAULT_MARKET), /has two seats/);
  assert.throws(() => startOffSeason({ ...state, drivers: state.drivers.slice(0, 20) }, DEFAULT_MARKET), /can't fill/);
  assert.throws(() => stepOffSeason(state, [], DEFAULT_MARKET), /not on/);
  assert.throws(() => startOffSeason(startOffSeason(state, DEFAULT_MARKET), DEFAULT_MARKET), /on already/);
});

/** A season that has ended, in which one customer team can choose a manufacturer and has a factory driver. */
function withFactoryDriver(seed: number) {
  const state = ended(seed);
  const team = state.teams.find((t) => t.kind === 'customer')!;
  const known = new Set(state.drivers.map((d) => d.id));
  // Nobody has retired from this team, and it can pay anybody.
  for (const s of team.seats) if (!known.has(s.driver!)) state.drivers.push({ ...state.drivers[0]!, id: s.driver! });
  team.manufacturerUntil = state.season;
  team.money = 500;
  const driver = team.seats[0]!.driver!;
  const contract = state.contracts.find((c) => c.driver === driver)!;
  Object.assign(contract, { holder: { type: 'manufacturer', id: team.manufacturer }, placedAt: team.id, until: state.season + 2 });
  const table = state.standings[0]!;
  // Any manufacturer would pick the champions.
  table.splice(table.indexOf(team.id), 1);
  table.unshift(team.id);
  const full = (id: string) => state.teams.filter((t) => t.kind === 'customer' && t.manufacturer === id && t.manufacturerUntil > state.season).length >= state.manufacturers.find((m) => m.id === id)!.customerSlots;
  const other = state.manufacturers.find((m) => m.id !== team.manufacturer && !full(m.id))!.id;
  return { state, team, driver, other };
}

test('a customer team that changes manufacturer loses its factory driver and has to learn the car', () => {
  const { state, team, driver, other } = withFactoryDriver(9);
  const step = stepOffSeason(startOffSeason(state, DEFAULT_MARKET), [{ type: 'manufacturer', team: team.id, manufacturer: other, seasons: 2 }], DEFAULT_MARKET);
  assert.deepEqual(step.rejected, []);
  const now = step.state.teams.find((t) => t.id === team.id)!;
  assert.deepEqual([now.manufacturer, now.manufacturerUntil, now.setupKnowledge, now.seats[0]!.driver], [other, state.season + 2, 0.4, null]);
  assert.equal(step.state.offSeason!.recalled[driver], team.manufacturer);
  const recall = step.news.find((n) => n.type === 'factory-recall' && n.drivers[0] === driver)!;
  assert.ok(recall.importance >= 75 && step.news.every((n) => n.type === 'factory-recall' || n.importance < recall.importance));

  const next = finish(step.state);
  assert.deepEqual(marketProblems(next), []);
  const move = next.moves.find((m) => m.driver === driver);
  if (move) assert.equal(move.facts.recalledBy, team.manufacturer);
  // And it learns: 0.7 after a season, then everything.
  const learned = [next];
  for (let i = 0; i < 2; i++) learned.push(startOffSeason({ ...finish(learned.at(-1)!), standings: state.standings }, DEFAULT_MARKET));
  assert.deepEqual(learned.map((s) => s.teams.find((t) => t.id === team.id)!.setupKnowledge), [0.4, 0.7, 1]);
});

test('a team that stays with its manufacturer keeps its factory driver, and does not pay them', () => {
  const { state, team, driver } = withFactoryDriver(9);
  const stay: MarketDecision = { type: 'manufacturer', team: team.id, manufacturer: team.manufacturer, seasons: 3 };
  // Its manufacturer's factory team has no open seat, so nobody is promoted.
  for (const t of state.teams) if (t.kind === 'factory') for (const s of t.seats) state.contracts.find((c) => c.driver === s.driver)!.until = 9;
  state.drivers.push(...state.teams.flatMap((t) => t.seats.map((s) => s.driver!)).filter((id) => !state.drivers.some((d) => d.id === id)).map((id) => ({ ...state.drivers[0]!, id })));
  const next = finish(decide(startOffSeason(state, DEFAULT_MARKET), stay));
  const now = next.teams.find((t) => t.id === team.id)!;
  assert.equal(now.seats[0]!.driver, driver);
  assert.equal(now.manufacturerUntil, state.season + 3);
});

test('a factory team never changes manufacturer, and other impossible deals are turned down too', () => {
  const { state, team, other } = withFactoryDriver(10);
  const factory = state.teams.find((t) => t.kind === 'factory')!;
  factory.manufacturerUntil = 0;
  const running = state.teams.find((t) => t.kind === 'customer' && t !== team)!;
  running.manufacturerUntil = state.season + 1;
  const off = startOffSeason(state, DEFAULT_MARKET);
  const poor = structuredClone(off);
  poor.teams.find((t) => t.id === team.id)!.money = 0;
  const why = (s: MarketState, ...list: [string, string, number][]) => stepOffSeason(s, list.map(([t, manufacturer, seasons]) => ({ type: 'manufacturer', team: t, manufacturer, seasons })), DEFAULT_MARKET).rejected.map((r) => r.reason);
  assert.deepEqual(why(off, [factory.id, other, 2]), ['factory-team']);
  assert.deepEqual(why(off, [running.id, other, 2]), ['deal-running']);
  assert.deepEqual(why(off, ['nobody', other, 2]), ['no-such-team']);
  assert.deepEqual(why(off, [team.id, 'nobody', 2]), ['no-such-manufacturer']);
  for (const seasons of [1, 4, 2.5]) assert.deepEqual(why(off, [team.id, other, seasons]), ['bad-contract']);
  assert.deepEqual(why(off, [team.id, other, 2], [team.id, other, 3]), ['already-decided']);
  assert.deepEqual(why(poor, [team.id, other, 2]), ['no-money']);
  assert.deepEqual(why(until('retain', off), [team.id, other, 2]), ['wrong-phase']);
});

test('a manufacturer with too few places takes the best teams that ask', () => {
  const state = ended(11);
  const customers = state.standings[0]!.map((id) => state.teams.find((t) => t.id === id)!).filter((t) => t.kind === 'customer');
  for (const t of customers) Object.assign(t, { manufacturerUntil: state.season, money: 100 });
  const wanted = state.manufacturers[0]!;
  wanted.customerSlots = 2;
  for (const m of state.manufacturers.slice(1)) m.customerSlots = 20;
  for (const t of customers) if (t.manufacturer === wanted.id) t.manufacturer = state.manufacturers[1]!.id;
  // Same money and same prize for all, so that only the results are left.
  const config = { ...DEFAULT_MARKET, prize: { first: 10, last: 10 } };
  const step = stepOffSeason(startOffSeason(state, config), customers.map((t) => ({ type: 'manufacturer', team: t.id, manufacturer: wanted.id, seasons: 2 })), config);
  assert.deepEqual(step.state.teams.filter((t) => t.kind === 'customer' && t.manufacturer === wanted.id).map((t) => t.id).sort(), customers.slice(0, 2).map((t) => t.id).sort());
  assert.deepEqual(step.rejected.map((r) => r.reason), customers.slice(2).map(() => 'no-place'));
});

test('a team can keep factory drivers out of a seat', () => {
  let found = 0;
  for (let seed = 0; seed < 20; seed++) {
    const off = until('place', startOffSeason(ended(seed), DEFAULT_MARKET));
    const offer = stepOffSeason(off, [], DEFAULT_MARKET).state.offSeason!.offers[0];
    if (!offer) continue;
    found++;
    assert.ok(offer.factory);
    const after = decide(off, { type: 'no-offer', seat: offer.seat });
    assert.ok(!after.offSeason!.offers.some((o) => o.seat === offer.seat));
    assert.equal(after.teams.flatMap((t) => t.seats).find((s) => s.id === offer.seat)!.driver, null);
  }
  assert.ok(found > 0);
});
