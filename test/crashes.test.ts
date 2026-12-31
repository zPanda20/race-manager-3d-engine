import assert from 'node:assert/strict';
import { before, test } from 'node:test';
import {
  TYRE_WALL, Track, barrierKindsOf, createRace, createRaceContext, initPhysics, raceChecksum, raceRecord, replayRace, step,
  type RaceContext, type RulesPlugin, type RunoffRules,
} from '../src/index.ts';
import { pitSetup } from './fixtures/entries.ts';
import { pitRules, type PitCar, type PitState } from './fixtures/pitRules.ts';
import { pitTrack } from './fixtures/pitTrack.ts';

const width = () => 12;
const plain: RunoffRules = { surface: 'grass', width, kerb: 0.6, speed: 35, mistakes: { share: 0.5, from: 1, to: 6 } };
const tyres = () => 'tyres';
const soft: RunoffRules = { ...plain, barrier: tyres, barriers: { tyres: TYRE_WALL } };
/** Tyres that catch a car at the shallow angle a car runs wide at. */
const sticky: RunoffRules = { ...plain, barrier: tyres, barriers: { tyres: { ...TYRE_WALL, catches: 1.5 } } };
const rulesWith = (runoff: RunoffRules, more: Partial<RulesPlugin<PitCar, PitState>> = {}): RulesPlugin<PitCar, PitState> => ({
  ...pitRules,
  surfaces: { ...pitRules.surfaces, grass: { ...pitRules.surfaces.asphalt, grip: 0.6, brake: 6, accel: 0.45, loose: true, dust: true, spinDrag: 6 } },
  runoff,
  recovery: { pause: [1, 2], turnRate: 0.9, turnSpeed: 2.5, gap: 2.5, waitSpeed: 5, maxWait: 8, returnSpeed: 12 },
  setupCar(ctx) {
    const own = pitRules.setupCar(ctx);
    return { ...own, pace: { ...own.pace, grass: 1 }, grip: { ...own.grip, grass: 1 } };
  },
  ...more,
});
const calm = { knobs: { ...pitRules.knobs, mistakeRate: 0, failureRate: 0 } };

const track = new Track(pitTrack);
const contexts = new Map<string, RaceContext>();
const ctxOf = (name: string, rules: RulesPlugin<PitCar, PitState>) => {
  if (!contexts.has(name)) contexts.set(name, createRaceContext(track, rules));
  return contexts.get(name)!;
};
before(async () => { await initPhysics(); });

/** One car sent wide into the barrier: how it leaves it. */
function intoBarrier(runoff: RunoffRules) {
  const setup = pitSetup(1, 3);
  const race = createRace(ctxOf(runoff === soft ? 'soft' : runoff === sticky ? 'sticky' : 'plain', rulesWith(runoff, calm)), { ...setup, entries: setup.entries.slice(0, 1) }, { frames: 'none' });
  const [car] = race.cars;
  while (car.path !== 'main' || car.lap < 1 || car.s < 60) step(race);
  race.runWide(car, -1, 40);
  car.mistakeTimer = 20;
  let hit = -1, slowest = Infinity, back = -1, lost = 0;
  for (let i = 0; i < 40 * 60 && back < 0; i++) {
    const before = Math.hypot(car.vx, car.vz);
    step(race);
    if (hit < 0 && race.events.some(e => e.type === 'barrier')) { hit = race.t; car.mistakeTimer = 0; lost = before - Math.hypot(car.vx, car.vz); }
    if (hit < 0) continue;
    slowest = Math.min(slowest, Math.hypot(car.vx, car.vz));
    if (car.off === 0 && car.state === 'drive') back = race.t - hit;
  }
  const out = { hit, slowest, back, lost, events: race.events.map(e => e.type + (e.note ? ' ' + e.note : '')) };
  race.dispose();
  return out;
}

test('barrier kinds are asked once per track and name every kind', () => {
  let asked = 0;
  const at = (_: Track, s: number, side: 1 | -1) => { asked++; return side > 0 && s < 100 ? 'tyres' : side < 0 && s > 200 ? 'foam' : null; };
  const kinds = barrierKindsOf(track, at);
  const count = asked;
  assert.equal(barrierKindsOf(track, at), kinds);
  assert.equal(asked, count);
  assert.deepEqual([...kinds.names].sort(), ['foam', 'tyres']);
  assert.ok(kinds.right.includes(-1) && kinds.right.includes(kinds.names.indexOf('tyres')));
  assert.throws(() => createRace(createRaceContext(track, rulesWith({ ...plain, barrier: at, barriers: { tyres: TYRE_WALL } })), pitSetup(1, 3), { frames: 'none' }), /foam/);
});

test('a plain wall lets a car slide on; tyres slow a car that brushes them, and catch one that hits them', () => {
  const wall = intoBarrier(plain), brush = intoBarrier(soft), caught = intoBarrier(sticky);
  assert.ok(wall.hit > 0 && brush.hit > 0 && caught.hit > 0, 'all three reach the barrier');
  assert.ok(wall.slowest > 20 && wall.lost < 3, `the wall barely slows the car (${wall.slowest}, ${wall.lost})`);
  assert.ok(brush.lost > 5 && brush.lost > 3 * wall.lost, `the tyres grab it (${brush.lost} m/s gone at once)`);
  assert.ok(brush.events.includes('barrier tyres') && !brush.events.some(e => e.startsWith('spin')), 'but a brush is not a crash');
  assert.ok(caught.slowest < 1, `a real hit stops it (${caught.slowest})`);
  assert.ok(caught.events.includes('barrier tyres') && caught.events.includes('spin in the tyres'));
  assert.ok(!wall.events.some(e => e.startsWith('spin')));
  assert.ok(caught.back > 6 && caught.back < 25, `it digs itself out and rejoins (${caught.back} s)`);
  assert.ok(caught.back > wall.back, `which costs more than the wall did (${caught.back} s, ${wall.back} s)`);
});

test('with barrier kinds but none soft at the place, the race is the same as before', () => {
  const none: RunoffRules = { ...plain, barrier: () => null, barriers: { tyres: TYRE_WALL } };
  const run = (runoff: RunoffRules, name: string) => {
    const race = createRace(ctxOf(name, rulesWith(runoff)), pitSetup(5, 6), { frames: 'none' });
    while (!race.finished) step(race);
    const sum = raceChecksum(race);
    race.dispose();
    return sum;
  };
  assert.equal(run(none, 'none'), run(plain, 'plain-busy'));
});

const crashing = rulesWith(soft, { bigCrashes: { perRace: 1.2, minSpeed: 40 } });

test('huge crashes: rare by the number asked for, each with wrecks that end as retirements', () => {
  const ctx = ctxOf('crashing', crashing);
  let crashes = 0, races = 0, flew = 0;
  for (let seed = 1; seed <= 14; seed++) {
    const race = createRace(ctx, pitSetup(seed, 6), { frames: 'none' });
    const wrecks = new Set<number>();
    let high = 0;
    while (!race.finished) {
      step(race);
      for (const c of race.cars) if (c.state === 'wreck') { wrecks.add(c.idx); high = Math.max(high, c.height); assert.ok(Number.isFinite(c.x + c.z + c.yaw + c.roll + c.pitch)); }
    }
    const events = race.events.filter(e => e.type === 'crash');
    assert.ok(events.length >= race.bigCrashes, 'every huge crash has its event');
    assert.equal(wrecks.size > 0, race.bigCrashes > 0);
    for (const e of events) assert.ok(e.value! >= 0.85 * 40, 'only at speed');
    const out = race.results().filter(r => r.note === 'crash').map(r => r.car);
    assert.deepEqual(out.sort(), [...wrecks].sort(), 'every wreck is out of the race, and nobody else for that reason');
    for (const i of wrecks) assert.ok(race.cars[i].state === 'retired' && race.cars[i].wrecked && race.cars[i].height === 0);
    assert.ok(race.results().some(r => r.status === 'finished'));
    crashes += race.bigCrashes; races++;
    if (high > 0.5) flew++;
    race.dispose();
  }
  assert.ok(crashes / races > 0.5 && crashes / races < 2, `about 1.2 a race (${crashes / races})`);
  assert.ok(flew > 0, 'some wrecks leave the ground');
});

test('huge crashes are part of the record: the same seed and commands replay to the same race', () => {
  const ctx = ctxOf('crashing', crashing);
  const seeds = [1, 2, 3, 4, 5, 6, 7, 8].filter(s => {
    const race = createRace(ctx, pitSetup(s, 6), { frames: 'none' });
    while (!race.finished) step(race);
    const any = race.bigCrashes > 0;
    race.dispose();
    return any;
  });
  assert.ok(seeds.length >= 3);
  for (const seed of seeds) {
  const race = createRace(ctx, pitSetup(seed, 6), { frames: 'none' });
  while (!race.finished) step(race);
  // Recording frames must not change the race: a wreck's flight is not part of the picture's state.
  for (const frames of ['none', 'all'] as const) {
    const replay = replayRace(ctx, raceRecord(race), { frames });
    assert.equal(raceChecksum(replay), raceChecksum(race), frames);
    replay.dispose();
  }
  race.dispose();
  }
});

test('without bigCrashes in the rules no car is ever a wreck', () => {
  const race = createRace(ctxOf('soft-busy', rulesWith(soft)), pitSetup(3, 6), { frames: 'none' });
  while (!race.finished) { step(race); assert.ok(race.cars.every(c => c.state !== 'wreck')); }
  assert.equal(race.bigCrashes, 0);
  assert.ok(!race.events.some(e => e.type === 'crash'));
  race.dispose();
});
