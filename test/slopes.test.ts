import assert from 'node:assert/strict';
import { before, test } from 'node:test';
import { F, Track, bankAt, buildLines, createRace, createRaceContext, initPhysics, raceChecksum, simulateRace, step, type ElevationDef, type RulesPlugin, type TrackDef } from '../src/index.ts';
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

/** The first corner banked 0.1 on the inside edge, 0.14 in the middle and 0.18 on the outside edge. */
const progressive = on({
  banks: [{ x: 350, z: -90, r: 70, slope: 0.14, across: [[-7, -0.04], [0, 0], [7, 0.04]], halfWidth: 8, edge: 4, a0: -Math.PI / 2, a1: 0, fade: 0.1 }],
});

test('progressive banking gets steeper from lane to lane, with no step between them', () => {
  const { main } = progressive.paths;
  const at = main.indexAt(main.project(...APEX).s);
  const slopes = measureSlopes(hilly, progressive, 'main');
  // It is a right-hander, so its outside is on the left.
  for (const [d, bank] of [[5, 0.1114], [0, 0.14], [-2.5, 0.1543], [-5, 0.1686]]) assert.ok(Math.abs(bankAt(slopes, at, d) - bank) < 0.004, `${d}: ${bankAt(slopes, at, d)}`);
  const place = (d: number) => main.pointAt(main.ss[at], d);
  let [height, tilt, bank] = [progressive.heightAt(...place(6)), progressive.normalAt(...place(6))[1], bankAt(slopes, at, 6)];
  for (let d = 5.9; d > -6; d -= 0.1) {
    const next: typeof tilt[] = [progressive.heightAt(...place(d)), progressive.normalAt(...place(d))[1], bankAt(slopes, at, d)];
    assert.ok(next[0] > height && next[0] - height < 0.02, `height at ${d}`);
    assert.ok(Math.abs(next[1] - tilt) < 3e-4 && next[2] >= bank - 1e-4 && next[2] - bank < 0.002, `tilt at ${d}`);
    [height, tilt, bank] = next;
  }
  assert.throws(() => on({ banks: [{ ...progressive.def.elevation.banks![0], across: [[3, 0], [-3, 0.1]] }] }), /across/);
});

test('a bank that is even across the road races the same as one with nothing said about it, and a steeper lane holds more', () => {
  const plain = banked(0.14);
  const even = on({ banks: [{ ...plain.def.elevation.banks![0], across: [[-7, 0], [7, 0]] }] });
  const [a, b] = [plain, even].map((track) => capsNear(track, ...APEX).slowest);
  assert.ok(Math.abs(a - b) < 0.1, `${a} ${b}`);

  /** How fast a car wants to go in the corner, `off` metres from its line, next to on it. */
  const loss = (track: Track) => {
    // Without downforce, so that the corner is well short of flat out.
    const slippery: RulesPlugin<PitCar, PitState> = { ...hilly, vehicle: { ...hilly.vehicle, downforce: 0 } };
    const race = createRace(createRaceContext(track, slippery), pitSetup(5, 2), { frames: 'none' });
    const [car] = race.cars;
    const { path, d } = race.line(car);
    car.i = path.indexAt(path.project(...APEX).s);
    const speed = (off: number) => {
      car.d = d[car.i] + off;
      return race.baseSpeed(car);
    };
    return (off: number) => speed(off) / speed(0);
  };
  // The loss for being off the line is the same on both tracks: what is left is the banking.
  const [flat, lanes] = [plain, progressive].map(loss);
  let last = 1;
  for (let off = -0.25; off > -6; off -= 0.25) {
    const now = lanes(off) / flat(off);
    assert.ok(now > last - 1e-4 && now - last < 0.01, `${off}: ${now} after ${last}`);
    last = now;
  }
  assert.ok(last > 1.01, `${last}`);
});

test('cars use the whole width of progressive banking, between lanes too, as smoothly as on an even bank', () => {
  /** How hard cars swerve and change speed in the banked corner (the worst in a thousand moments), and where across the road they are. */
  const drive = (track: Track) => {
    const race = createRace(createRaceContext(track, hilly), pitSetup(5, 3), { frames: 'none' });
    const { main } = track.paths;
    const apex = main.project(...APEX).s;
    const [swerves, brakes, places] = [[] as number[], [] as number[], new Set<number>()];
    while (!race.finished) {
      const before = race.cars.map((c) => ({ side: c.dDot, v: c.v }));
      step(race);
      race.cars.forEach((c, i) => {
        if (c.state !== 'drive' || c.path !== 'main' || Math.abs(c.s - apex) > 50) return;
        swerves.push(Math.abs(c.dDot - before[i].side));
        brakes.push(Math.abs(c.v - before[i].v));
        places.add(Math.round(c.d * 2));
      });
    }
    const worst = (all: number[]) => all.sort((x, y) => x - y)[Math.floor(all.length * 0.999)];
    return { swerve: worst(swerves), brake: worst(brakes), places };
  };
  const [even, lanes] = [banked(0.14), progressive].map(drive);
  assert.ok(lanes.swerve < even.swerve * 1.25 && lanes.brake < even.brake * 1.25, `${lanes.swerve} ${even.swerve} ${lanes.brake} ${even.brake}`);
  const all = [...lanes.places].sort((x, y) => x - y);
  // Every half metre between the lowest and the highest car has had one in it.
  assert.ok(all.length >= 12 && all[all.length - 1] - all[0] === all.length - 1, all.join(' '));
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

test('where every lane is flat out, progressive banking leaves the cars as quick as an even bank does', () => {
  const gentle: RulesPlugin<PitCar, PitState> = { ...hilly, surfaces: { ...hilly.surfaces, asphalt: { ...hilly.surfaces.asphalt, grip: 9 } } };
  const [even, lanes] = [banked(0.14), progressive].map((track) => {
    const race = createRace(createRaceContext(track, gentle), pitSetup(5, 2), { frames: 'none' });
    const [car] = race.cars;
    car.pace.asphalt = 1.03;
    car.i = track.paths.main.indexAt(track.paths.main.project(...APEX).s);
    car.d = race.line(car).d[car.i];
    return race.baseSpeed(car);
  });
  assert.ok(Math.abs(lanes - even) < 0.02, `${lanes} ${even}`);
  assert.ok(lanes > hilly.vehicle.maxSpeed);
});
