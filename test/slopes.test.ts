import assert from 'node:assert/strict';
import { before, test } from 'node:test';
import { F, Track, buildLines, createRace, createRaceContext, initPhysics, raceChecksum, simulateRace, step, type ElevationDef, type RulesPlugin, type TrackDef } from '../src/index.ts';
import { measureSlopes } from '../src/sim/slopes.ts';
import { pitRules, type PitCar, type PitState } from './fixtures/pitRules.ts';
import { pitTrack } from './fixtures/pitTrack.ts';
import { pitSetup } from './fixtures/entries.ts';

const hilly: RulesPlugin<PitCar, PitState> = { ...pitRules, slopes: true };
/** The test circuit with other ground. Its lap runs along +x on the top straight (z = -160) and back along the bottom one (z = 160). */
const on = (elevation: Partial<ElevationDef>): Track => new Track({ ...pitTrack, elevation: { ...pitTrack.elevation, ...elevation } } as TrackDef);
const tilted = on({ plane: { h0: 0, dhdx: 0.05, dhdz: 0 } });
/** The first corner (centre 350, -90, radius 70), banked by `slope`. */
const banked = (slope: number) => on({ banks: [{ x: 350, z: -90, r: 70, slope, halfWidth: 7, edge: 4, a0: -Math.PI / 2, a1: 0, fade: 0.1 }] });

/** Speed caps on the lap near a place. */
const capsNear = (track: Track, x: number, z: number, rules = hilly) => {
  const { main } = buildLines(rules, track).lines;
  const at = main.path.indexAt(main.path.project(x, z).s);
  return { main, at, slowest: Math.min(...main.vCap.slice(at - 25, at + 25)) };
};
/** The apex of the first corner. */
const APEX: [number, number] = [350 + 70 * Math.SQRT1_2, -90 - 70 * Math.SQRT1_2];

before(initPhysics);

const raced = (track: Track, rules: RulesPlugin<PitCar, PitState>) => {
  const race = createRace(createRaceContext(track, rules), pitSetup(5, 2), { frames: 'none' });
  while (!race.finished) step(race);
  return race;
};

test('on a flat track nothing changes, to the bit', () => {
  const sums = [pitRules, hilly].map((rules) => raceChecksum(raced(new Track(pitTrack), rules)));
  assert.equal(sums[0], sums[1]);
});

test('climbs, banking, dips and crests are measured the right way round', () => {
  const up = measureSlopes(hilly, tilted, 'main');
  const top = tilted.paths.main.indexAt(100);
  const bottom = tilted.paths.main.indexAt(tilted.paths.main.project(0, 160).s);
  assert.ok(Math.abs(up.climb[top] - 0.05) < 1e-3 && Math.abs(up.climb[bottom] + 0.05) < 1e-3);
  assert.ok(up.top[top] < pitRules.vehicle.maxSpeed && up.top[bottom] > pitRules.vehicle.maxSpeed);

  const track = banked(0.1);
  const corner = track.paths.main.indexAt(track.paths.main.project(...APEX).s);
  assert.ok(Math.abs(measureSlopes(hilly, track, 'main').bank[corner] - 0.1) < 0.01, 'a right-hander with its outside, left, edge higher');

  const hill = on({ bumps: [{ x: 100, z: -160, r: 60, h: 3 }] });
  assert.ok(measureSlopes(hilly, hill, 'main').dip[hill.paths.main.indexAt(100)] < -5e-4, 'light over the crest');
});

test('a banked corner is quicker, and one that falls away is slower', () => {
  const [away, flat, towards] = [-0.08, 0, 0.08].map((slope) => capsNear(banked(slope), ...APEX).slowest);
  assert.ok(away < flat - 1 && towards > flat + 1, `${away} ${flat} ${towards}`);
});

test('a crest in a corner takes grip away, and a dip gives some', () => {
  const [crest, flat, dip] = [3, 0, -3].map((h) => capsNear(on({ bumps: [{ x: APEX[0], z: APEX[1], r: 50, h }] }), ...APEX).slowest);
  assert.ok(crest < flat && dip > flat, `${crest} ${flat} ${dip}`);
});

test('in a race, cars are slower at the top of a climb and quicker at the bottom of a descent', () => {
  const race = (track: Track) => simulateRace(createRaceContext(track, hilly), pitSetup(5, 2));
  /** Fastest any car goes on the first lap or two near a place. */
  const fastest = (view: ReturnType<typeof race>, x: number, z: number) => {
    let best = 0;
    for (let i = 0; i < view.frames.length; i += view.stride) {
      const [cx, , cz] = view.frames.subarray(i, i + 3);
      if (Math.abs(cx - x) < 25 && Math.abs(cz - z) < 8) best = Math.max(best, view.frames[i + F.speed]);
    }
    return best;
  };
  const [flat, slope] = [race(new Track(pitTrack)), race(tilted)];
  assert.ok(fastest(slope, 200, -160) < fastest(flat, 200, -160) - 0.5, 'up the top straight');
  assert.ok(fastest(slope, -200, 160) > fastest(flat, -200, 160) + 0.5, 'down the bottom one');
  assert.ok(slope.results.filter((r) => r.status === 'finished').length >= 8);
});
