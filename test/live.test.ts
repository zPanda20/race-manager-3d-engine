import assert from 'node:assert/strict';
import { before, test } from 'node:test';
import { Track, TICK, TICK_RATE, createRace, createRaceContext, dmath, initPhysics, raceChecksum, raceRecord, replayRace, simulateRace, step, writeFrame, frameStride, F, type Command, type Race, type RaceContext, type RaceRecord } from '../src/index.ts';
import { pitRules, PIT_LIMIT, type PitCar, type PitState } from './fixtures/pitRules.ts';
import { pitTrack } from './fixtures/pitTrack.ts';
import { pitSetup } from './fixtures/entries.ts';

let ctx: RaceContext;
before(async () => {
  await initPhysics();
  ctx = createRaceContext(new Track(pitTrack), pitRules);
});

const run = (race: Race, commands: (tick: number) => Command[] = () => []) => {
  while (!race.finished) step(race, commands(race.tick + 1));
  return race;
};
const same = (a: Race, b: Race) => {
  const [x, y] = [a.timeline(), b.timeline()];
  assert.equal(raceChecksum(a), raceChecksum(b));
  assert.deepEqual(Buffer.from(x.frames.buffer), Buffer.from(y.frames.buffer));
  assert.deepEqual(x.events, y.events);
  assert.deepEqual(x.results, y.results);
};

/** Orders at odd moments, as players would give them. */
const orders = (tick: number): Command[] => {
  const s = tick / TICK_RATE;
  if (tick === 301) return [{ car: 0, type: 'mode', value: 'push' }, { car: 3, type: 'mode', value: 'save' }];
  if (tick === 1777) return [{ car: 2, type: 'box' }, { car: 0, type: 'nonsense' }];
  if (tick === 2500) return [{ car: 5, type: 'mode', value: 'push', tick: 2611 }];
  if (s === 60) return [{ car: -1, type: 'safety-car', value: true }];
  if (s === 75) return [{ car: -1, type: 'safety-car', value: false }];
  return [];
};

test('stepping live with no commands gives the same race as simulating it in one go', () => {
  for (const seed of [1, 2, 3]) {
    const live = run(createRace(ctx, pitSetup(seed)));
    const once = simulateRace(ctx, pitSetup(seed));
    assert.deepEqual(live.timeline(), once);
  }
});

test('a race replayed from its record (through JSON) is bit-identical', () => {
  for (const seed of [4, 5]) {
    const live = run(createRace(ctx, pitSetup(seed)), orders);
    const record = JSON.parse(JSON.stringify(raceRecord(live))) as RaceRecord;
    assert.deepEqual(record.commands.map((c) => [c.tick, c.car, c.type]), [[301, 0, 'mode'], [301, 3, 'mode'], [1777, 2, 'box'], [2611, 5, 'mode'], [3600, -1, 'safety-car'], [4500, -1, 'safety-car']]);
    same(live, replayRace(ctx, record));
    // And in a context of its own, as on another machine.
    same(live, replayRace(createRaceContext(new Track(pitTrack), pitRules), record));
  }
});

test('commands change the race, and only from their tick on', () => {
  const plain = createRace(ctx, pitSetup(6));
  const told = createRace(ctx, pitSetup(6));
  while (plain.tick < 899) {
    step(plain);
    step(told, told.tick === 0 ? [{ tick: 900, car: 1, type: 'mode', value: 'push' }] : []);
    if (plain.tick % 100 === 99) assert.equal(raceChecksum(plain), raceChecksum(told), `tick ${plain.tick}`);
  }
  assert.equal(raceChecksum(plain), raceChecksum(told));
  step(plain);
  step(told);
  assert.notEqual(raceChecksum(plain), raceChecksum(told));
  assert.equal((told as Race<PitCar, PitState>).cars[1].ext.mode, 2);
  assert.equal((plain as Race<PitCar, PitState>).cars[1].ext.mode, 1);
  plain.dispose();
  told.dispose();
});

test('the order of commands within a tick is the order they came in', () => {
  const race = createRace<PitCar, PitState>(ctx, pitSetup(7));
  step(race, [{ car: 0, type: 'mode', value: 'push' }, { car: 0, type: 'mode', value: 'save' }]);
  assert.equal(race.cars[0].ext.mode, 0);
  race.dispose();
});

test('late commands go into the next tick and are logged with the tick they got', () => {
  const race = createRace(ctx, pitSetup(8));
  step(race, [], 100 * TICK);
  step(race, [{ tick: 40, car: 0, type: 'mode', value: 'push' }]);
  assert.deepEqual(race.log, [{ tick: 101, car: 0, type: 'mode', value: 'push' }]);
  race.dispose();
});

test('bad commands are refused, say why, and stay out of the log', () => {
  const race = createRace(ctx, pitSetup(9));
  const loop: Record<string, unknown> = {};
  loop.self = loop;
  const { rejected } = step(race, [
    { car: 99, type: 'mode', value: 'push' },
    { car: 0, type: 'mode', value: 'warp' },
    { car: 0, type: 'mode', value: loop },
    { car: 0, type: 'mode', value: 'push', tick: 2.5 },
    { car: 0, type: 'fly' },
    null as unknown as Command,
  ]);
  assert.equal(rejected.length, 6);
  assert.ok(rejected.every((r) => r.reason.length > 3));
  assert.equal(race.log.length, 0);
  // And they left no trace.
  const clean = createRace(ctx, pitSetup(9));
  step(clean);
  assert.equal(raceChecksum(race), raceChecksum(clean));
  race.dispose();
  clean.dispose();
});

test('several ticks at once are the same as one at a time, and dt must be whole ticks', () => {
  const a = createRace(ctx, pitSetup(10));
  const b = createRace(ctx, pitSetup(10));
  const events = step(a, [], 600 * TICK).events;
  const single = [];
  for (let i = 0; i < 600; i++) single.push(...step(b).events);
  assert.equal(raceChecksum(a), raceChecksum(b));
  assert.deepEqual(events, single);
  assert.throws(() => step(a, [], 0.02), /whole number of ticks/);
  assert.throws(() => step(a, [], 0), /whole number of ticks/);
  a.dispose();
  b.dispose();
});

test('races run side by side without touching each other, whatever they record', () => {
  const alone = [11, 12].map((seed) => raceChecksum(run(createRace(ctx, pitSetup(seed)), orders)));
  const a = createRace(ctx, pitSetup(11), { frames: 'latest' });
  const b = createRace(ctx, pitSetup(12), { frames: 'none' });
  while (!a.finished || !b.finished) {
    step(a, orders(a.tick + 1));
    step(b, orders(b.tick + 1));
  }
  assert.deepEqual([raceChecksum(a), raceChecksum(b)], alone);
});

test('a replayed race can carry on where it was, as after a server restart', () => {
  const whole = run(createRace(ctx, pitSetup(13)), orders);
  const cut = createRace(ctx, pitSetup(13));
  while (cut.tick < 2000) step(cut, orders(cut.tick + 1));
  const back = replayRace(ctx, raceRecord(cut));
  assert.equal(back.tick, 2000);
  same(whole, run(back, orders));
  cut.dispose();
});

test('a record from other rules or another engine is refused', () => {
  const race = createRace(ctx, pitSetup(14));
  step(race);
  const record = raceRecord(race);
  assert.throws(() => replayRace(ctx, { ...record, engine: '9.9.9' }), /9\.9\.9/);
  assert.throws(() => replayRace(ctx, { ...record, rules: { id: 'test-pits', version: '2' } }), /test-pits 2/);
  race.dispose();
});

test('Math.random is never used, and nothing depends on the engine\'s own sin and cos', () => {
  const real = { random: Math.random, sin: Math.sin, cos: Math.cos, atan2: Math.atan2, exp: Math.exp, hypot: Math.hypot, pow: Math.pow };
  const banned = () => assert.fail('the simulation used a Math function that differs per machine');
  Object.assign(Math, { random: banned, sin: banned, cos: banned, atan2: banned, exp: banned, hypot: banned, pow: banned });
  try {
    const race = createRace(ctx, pitSetup(15));
    step(race, orders(301), 1800 * TICK);
    race.dispose();
  } finally {
    Object.assign(Math, real);
  }
  assert.ok(Math.abs(dmath.sin(1) - Math.sin(1)) < 1e-15);
});

// --- What the plug-in interface has to be able to do -----------------------------------------

test('pit stops: cars leave the lap, keep to the limit, stop, and the lap still counts', () => {
  const race = createRace<PitCar, PitState>(ctx, pitSetup(16, 6));
  let fastest = 0;
  let stood = 0;
  while (!race.finished) {
    step(race, race.tick + 1 === 1500 ? [{ car: 4, type: 'box' }] : []);
    const c = race.cars[4];
    if (c.path === 'pit' && c.s > 60 && c.s < 330) fastest = Math.max(fastest, c.v);
    if (c.parked) stood += TICK;
  }
  const mine = race.events.filter((e) => e.cars[0] === 4);
  assert.ok(mine.some((e) => e.type === 'pit-in') && mine.some((e) => e.type === 'pit-out'));
  assert.ok(fastest > 15 && fastest <= PIT_LIMIT + 0.5, `went ${fastest} m/s in the pit lane`);
  const result = race.results().find((r) => r.car === 4)!;
  const stops = result.extra!.stops as number;
  assert.ok(stops >= 1);
  assert.ok(Math.abs(stood - 2.5 * stops) < 0.05 * stops, `stood for ${stood} s in ${stops} stops`);
  assert.equal(result.lapTimes.length + result.lapsDown, 6);
  // The pit lane passes the start line: progress never jumps by a lap.
  assert.ok(race.timeline().firstReach.every((v, i, a) => i === 0 || v < 0 || v >= a[i - 1]));
});

test('progress only ever moves smoothly, on the lap and through the pits', () => {
  const race = createRace<PitCar, PitState>(ctx, pitSetup(17, 4));
  const last = race.cars.map((c) => c.progress);
  while (!race.finished) {
    step(race, race.tick + 1 === 1200 ? [{ car: 0, type: 'box' }, { car: 7, type: 'box' }] : []);
    race.cars.forEach((c, i) => {
      assert.ok(Math.abs(c.progress - last[i]) < 6 || c.finished, `car ${i} jumped ${c.progress - last[i]} m at tick ${race.tick} on ${c.path}`);
      last[i] = c.progress;
    });
  }
});

test('a safety car slows everyone and stops the passing', () => {
  const race = createRace<PitCar, PitState>(ctx, pitSetup(18, 6));
  step(race, [], 1500 * TICK);
  step(race, [{ car: -1, type: 'safety-car', value: true }], 480 * TICK);
  assert.ok(race.cars.every((c) => c.v < 36), 'someone is still at racing speed');
  race.dispose();
});

test('frames carry the rules\' own values after the engine\'s', () => {
  const race = createRace<PitCar, PitState>(ctx, pitSetup(19), { frames: 'latest' });
  step(race, [{ car: 2, type: 'mode', value: 'push' }], 1200 * TICK);
  const stride = frameStride(pitRules);
  const frame = writeFrame(race);
  assert.equal(frame.length, 10 * stride);
  assert.equal(frame[2 * stride + F.route + 1], 2);
  assert.equal(frame[3 * stride + F.route + 1], 1);
  assert.ok(frame[2 * stride + F.route + 2] > frame[3 * stride + F.route + 2], 'pushing wears the tyres more');
  race.dispose();
});
