import assert from 'node:assert/strict';
import { before, test } from 'node:test';
import {
  Track,
  barriersOf,
  createRace,
  createRaceContext,
  initPhysics,
  raceChecksum,
  raceRecord,
  replayRace,
  step,
  type BarrierInfo,
  type Race,
  type RaceContext,
  type RulesPlugin,
  type RunoffRules,
} from '../src/index.ts';
import { pitSetup } from './fixtures/entries.ts';
import { pitRules, type PitCar, type PitState } from './fixtures/pitRules.ts';
import { pitTrack } from './fixtures/pitTrack.ts';

const ROOM = 12;
const runoff: RunoffRules = { surface: 'grass', width: () => ROOM, kerb: 0.6, speed: 35, mistakes: { share: 0.5, from: 1, to: 6 } };
const rules: RulesPlugin<PitCar, PitState> = {
  ...pitRules,
  surfaces: { ...pitRules.surfaces, grass: { ...pitRules.surfaces.asphalt, grip: 0.6, brake: 6, accel: 0.45, loose: true, dust: true, spinDrag: 6 } },
  runoff,
  recovery: { pause: [1, 2], turnRate: 0.9, turnSpeed: 2.5, gap: 2.5, waitSpeed: 5, maxWait: 8, returnSpeed: 12 },
  setupCar(ctx) {
    const own = pitRules.setupCar(ctx);
    return { ...own, pace: { ...own.pace, grass: 1 }, grip: { ...own.grip, grass: 1 } };
  },
};
/** Nothing goes wrong by itself. */
const calm: typeof rules = { ...rules, knobs: { ...rules.knobs, mistakeRate: 0, failureRate: 0 } };

const track = new Track(pitTrack);
const half = track.paths.main.width / 2;
let ctx: RaceContext;
let calmCtx: RaceContext;
before(async () => {
  await initPhysics();
  ctx = createRaceContext(track, rules);
  calmCtx = { ...ctx, rules: calm, slower: new Map() };
});

/** One car, flat out on its first lap, at least this far along (m). */
const alone = (at: number, context = calmCtx): Race<PitCar, PitState> => {
  const setup = pitSetup(1, 3);
  const race = createRace<PitCar, PitState>(context, { ...setup, entries: setup.entries.slice(0, 1) }, { frames: 'none' });
  while (race.cars[0].path !== 'main' || race.cars[0].lap < 1 || race.cars[0].s < at) step(race);
  return race;
};
const until = (race: Race, done: () => boolean, seconds = 40) => {
  const from = race.t;
  while (!done()) {
    step(race);
    assert.ok(race.t - from < seconds, 'it took too long');
  }
  return race.t - from;
};

test('barriers leave room beside the lap, and none towards another road', () => {
  const { left, right } = barriersOf(track, runoff.width);
  assert.equal(barriersOf(track, runoff.width).left, left, 'worked out once');
  assert.ok(Math.max(...left) === half + ROOM || Math.max(...right) === half + ROOM);
  const { main, pit } = track.paths;
  for (const [side, at] of [[-1, left], [1, right]] as const) {
    at.forEach((r, i) => {
      assert.ok(r >= half && r <= half + ROOM);
      assert.ok(Math.abs(r - at[(i + 1) % at.length]) <= 0.2501, 'no wall to hit head on');
      const [x, z] = main.pointAt(main.ss[i], side * r);
      assert.ok(main.project(x, z).dist > r - 1.5, `${side} ${i}: nearer another part of the lap`);
      if (r > half + 0.01) assert.ok(pit.project(x, z).dist >= pit.width / 2, `${side} ${i}: on the pit lane`);
    });
  }
});

test('a car that runs wide goes off, and comes back near there', () => {
  const race = alone(60);
  const [car] = race.cars;
  race.runWide(car, -1, 4);
  until(race, () => car.off > 2);
  assert.equal(race.surface(car), 'grass');
  const from = car.s;
  until(race, () => car.off === 0 && Math.abs(car.d) < half, 10);
  assert.ok(car.s - from < 250, `${car.s - from} m on`);
  assert.deepEqual(race.events.filter((e) => ['off', 'rejoin'].includes(e.type)).map((e) => e.type), ['off', 'rejoin']);
  race.dispose();
});

test('a paved apron counts as road, up to its edge', () => {
  const race = alone(60, { ...calmCtx, rules: { ...calm, runoff: { ...runoff, paved: (_, __, side) => (side < 0 ? 7 : 0) } } });
  const [car] = race.cars;
  race.runWide(car, -1, 4);
  until(race, () => -car.d > half + 2);
  until(race, () => Math.abs(car.d) < half);
  assert.ok(!race.events.some((e) => e.type === 'off'));
  race.runWide(car, -1, 11);
  until(race, () => car.off > 0);
  assert.ok(-car.d > half + 7);
  race.dispose();
});

test('cars use the whole width where the road gets wider, and no more than there is', () => {
  const { main } = pitTrack.paths;
  const wide = new Track({ ...pitTrack, paths: { ...pitTrack.paths, main: { ...main, widths: [[0, 20], [track.lapLength / 2, 10]] } } });
  const context = createRaceContext(wide, calm);
  const { path, d } = context.lines.main;
  let most = 0;
  d.forEach((at, i) => {
    assert.ok(Math.abs(at) <= path.halves[i] - 1.69);
    most = Math.max(most, Math.abs(at));
  });
  assert.ok(most > main.width / 2);
  const { left, right } = barriersOf(wide, runoff.width);
  path.halves.forEach((h, i) => assert.ok(left[i] >= h - 0.3 && right[i] >= h - 0.3));
});

test('a spin off the road ends at a standstill, takes time, and rejoins beside where it stopped', () => {
  const race = alone(60);
  const [car] = race.cars;
  race.runWide(car, -1, 6);
  until(race, () => car.off > 3);
  race.startSpin(car, 4);
  const stopping = until(race, () => car.state === 'recover');
  assert.ok(Math.hypot(car.vx, car.vz) < 1.5 && car.off > 0);
  const from = car.s;
  const turning = until(race, () => car.state === 'drive');
  assert.ok(stopping + turning > 5, `${stopping} + ${turning} s`);
  until(race, () => car.off === 0);
  assert.ok(Math.abs(car.s - from) < 80, `${car.s - from} m from where it stopped`);
  race.dispose();
});

test('nobody gets past a barrier, and the rules hear where it hit', () => {
  const hits: BarrierInfo[] = [];
  const heard = { ...calm, onBarrier: (_: unknown, __: unknown, hit: BarrierInfo) => void hits.push(hit) };
  const race = alone(60, { ...calmCtx, rules: heard });
  const [car] = race.cars;
  race.runWide(car, -1, 40);
  car.mistakeTimer = 20;
  until(race, () => hits.length > 0);
  for (let i = 0; i < 300; i++) {
    step(race);
    assert.ok(-car.d < half + ROOM);
  }
  assert.ok(hits[0].speed > 1 && hits[0].across < 0, 'the left side is towards the left barrier');
  assert.equal(race.events.find((e) => e.type === 'barrier')!.value, hits[0].speed);
  race.dispose();
});

test('a car on its own holds its line through fast bends', () => {
  const race = alone(5);
  const [car] = race.cars;
  while (car.lap < 2) {
    step(race);
    if (car.path === 'main' && car.rejoining === null) assert.ok(Math.abs(car.d - race.line(car).d[car.i]) < 1.5, `${car.d} at ${car.s} m`);
  }
  race.dispose();
});

/** Somebody runs wide or spins every ten seconds. */
const clumsy: typeof rules = {
  ...rules,
  beforeTick(race, dt) {
    pitRules.beforeTick?.(race, dt);
    if (race.tick % 600 !== 599) return;
    const car = race.cars[Math.floor(race.rng() * race.cars.length)];
    if (car.state !== 'drive' || car.path !== 'main') return;
    if (race.rng() < 0.3) race.startSpin(car, 4);
    else race.runWide(car, race.rng() < 0.5 ? -1 : 1, 1 + race.rng() * 6);
  },
};

test('a line that swings across does not carry a car already on that side off the road', () => {
  // As when a car out of the pits, still on its own side, picks up the line for the next bend.
  let hold = true;
  const holding: typeof rules = {
    ...calm,
    drive(race, car, target) {
      calm.drive?.(race, car, target);
      if (!hold || car.path !== 'main') return;
      target.d = half - 1.6;
      target.follow = false;
    },
  };
  const race = alone(150, { ...ctx, rules: holding, slower: new Map() });
  hold = false;
  const [car] = race.cars;
  assert.ok(car.d > half - 2.5);
  const { main } = car.lines.lines;
  const from = car.i;
  const d = main.d.slice();
  const slope = main.slope.slice();
  for (let n = 0; n < 40; n++) {
    d[from + n] = -4 + n * 0.2;
    slope[from + n] = 0.2;
  }
  car.lines = { ...car.lines, lines: { ...car.lines.lines, main: { ...main, d, slope } } };
  let widest = 0;
  until(race, () => {
    widest = Math.max(widest, Math.abs(car.d));
    return car.i > from + 80;
  });
  assert.ok(widest < half, `${widest} m from the middle`);
});

test('whole races come home, and replay to the bit', () => {
  const context = { ...ctx, rules: clumsy, slower: new Map() };
  let offs = 0;
  for (const seed of [1, 2, 3]) {
    const race = createRace(context, pitSetup(seed), { frames: 'none' });
    while (!race.finished) step(race);
    assert.ok(race.results().every((r) => r.status === 'finished' || r.note === 'retired'));
    offs += race.events.filter((e) => e.type === 'off').length;
    assert.equal(raceChecksum(replayRace(context, raceRecord(race), { frames: 'none' })), raceChecksum(race));
  }
  assert.ok(offs > 10);
});
