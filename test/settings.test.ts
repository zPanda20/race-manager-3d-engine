/** Settings that are off by default: where racing lines go (`lines`), fuel weight (`fuel`), the tow (`tow`) and cars that roll (`rolling`). */
import assert from 'node:assert/strict';
import { before, test } from 'node:test';
import { Track, buildLines, createRace, createRaceContext, initPhysics, raceChecksum, step, type Race, type RulesPlugin, type RunoffRules } from '../src/index.ts';
import { field } from './fixtures/entries.ts';
import { pitRules, type PitCar, type PitState } from './fixtures/pitRules.ts';
import { pitTrack } from './fixtures/pitTrack.ts';

type Rules = RulesPlugin<PitCar, PitState>;
const track = new Track(pitTrack);
const half = track.paths.main.width / 2;
const room = (metres: number): RunoffRules => ({ surface: 'grass', width: () => metres, kerb: 0.6, speed: 35, mistakes: { share: 0.5, from: 1, to: 6 } });
const grass: Rules = {
  ...pitRules,
  surfaces: { ...pitRules.surfaces, grass: { ...pitRules.surfaces.asphalt, grip: 0.6, brake: 6, accel: 0.45, loose: true, dust: true, spinDrag: 6 } },
  runoff: room(12),
  setupCar(ctx) {
    const own = pitRules.setupCar(ctx);
    return { ...own, pace: { ...own.pace, grass: 1 }, grip: { ...own.grip, grass: 1 } };
  },
};
/** Nothing goes wrong by itself, and every lap is the same. */
const calm: Rules = { ...pitRules, knobs: { ...pitRules.knobs, mistakeRate: 0, failureRate: 0, lapVariation: 0, slipstream: 0 } };
const widest = (rules: Rules) => Math.max(...Array.from(buildLines(rules, track).lines.main.d, Math.abs));

before(() => initPhysics());

const run = (rules: Rules, cars: number, laps: number, each?: (race: Race<PitCar, PitState>) => void) => {
  const equal = field(cars).map((e) => ({ ...e, driver: { ...e.driver, ratings: field(1)[0].driver.ratings } }));
  const race = createRace<PitCar, PitState>(createRaceContext(track, rules), { seed: 5, laps, entries: equal }, { frames: 'none' });
  while (!race.finished) {
    step(race);
    each?.(race);
    assert.ok(race.t < 900, 'the race took too long');
  }
  return race;
};

test('lines: the default is 1.7 m inside the edge, and a smaller margin uses more road', () => {
  const plain = buildLines(grass, track).lines.main.d;
  assert.deepEqual(buildLines({ ...grass, lines: {} }, track).lines.main.d, plain);
  assert.deepEqual(buildLines({ ...grass, lines: { edgeMargin: 1.7 } }, track).lines.main.d, plain);
  assert.ok(widest(grass) <= half - 1.7 + 1e-9);
  const near = widest({ ...grass, lines: { edgeMargin: 1.2 } });
  assert.ok(near > half - 1.7 && near <= half - 1.2 + 1e-9, `${near}`);
});

test('lines: cars use the kerbs where there is room beside the road, and not beside a wall', () => {
  const kerbs = { margin: 0.4, room: 3 };
  const open = widest({ ...grass, lines: { kerbs } });
  assert.ok(open > half - 1.7 + 0.5 && open <= half - 0.4 + 1e-9, `${open}`);
  const walled: Rules = { ...grass, runoff: room(1) };
  assert.deepEqual(buildLines({ ...walled, lines: { kerbs } }, track).lines.main.d, buildLines(walled, track).lines.main.d);
  assert.deepEqual(buildLines({ ...pitRules, lines: { kerbs } }, track).lines.main.d, buildLines(pitRules, track).lines.main.d, 'no run-off rules: every edge is a wall');
});

test('lines: with commit, a car alone stays nearer its line', () => {
  const lines = { kerbs: { margin: 0.4, room: 3 } };
  const worst = (rules: Rules) => {
    let most = 0;
    const race = run({ ...rules, knobs: calm.knobs }, 1, 2, (race) => {
      const [c] = race.cars;
      if (c.lap === 2 && c.path === 'main') most = Math.max(most, Math.abs(c.d - race.line(c).d[c.i]));
    });
    assert.equal(race.events.filter((e) => e.type === 'off').length, 0);
    race.dispose();
    return most;
  };
  const loose = worst({ ...grass, lines });
  const tight = worst({ ...grass, lines: { ...lines, commit: true } });
  assert.ok(tight < loose, `${tight} against ${loose}`);
});

test('fuel: a heavy car is slower, is quicker once more has burnt off, and a thirsty engine burns more', () => {
  const laps = (load: number, burn = 1) => {
    const rules: Rules = { ...calm, fuel: { load, burn: 0.4 }, setupCar: (ctx) => ({ ...calm.setupCar(ctx), fuel: { burn } }) };
    const race = run(rules, 1, 4);
    const [car] = race.cars;
    const out = { times: [...car.lapTimes], left: car.fuel };
    race.dispose();
    return out;
  };
  const empty = laps(0);
  const full = laps(80);
  const thirsty = laps(80, 1.3);
  assert.ok(full.times[1] > empty.times[1] + 0.2, `${full.times[1]} against ${empty.times[1]}`);
  assert.ok(thirsty.times[1] < full.times[1], 'quicker with less on board');
  assert.ok(full.left < 80 && full.left > 0);
  assert.ok(Math.abs((80 - thirsty.left) / (80 - full.left) - 1.3) < 0.02, 'a third more for a burn of 1.3');
  assert.equal(empty.left, 0);
});

test('fuel and tow: without the rules nothing changes, and with them the checksum covers them', () => {
  const sum = (rules: Rules) => {
    const race = run(rules, 6, 2);
    const s = raceChecksum(race);
    assert.ok(rules.fuel || race.cars.every((c) => c.fuel === 0));
    assert.ok(rules.tow || race.cars.every((c) => c.tow === 0));
    race.dispose();
    return s;
  };
  const plain = sum(pitRules);
  assert.equal(sum({ ...pitRules, setupCar: (ctx) => ({ ...pitRules.setupCar(ctx), aero: 1.4, fuel: { load: 50, burn: 2 } }) }), plain, 'a car may say more than the rules use');
  assert.notEqual(sum({ ...pitRules, fuel: { load: 50, burn: 0.05 } }), plain);
  assert.notEqual(sum({ ...pitRules, tow: { strength: 0.1 } }), plain);
});

test('tow: the car behind gains on a straight and gets past, and more aero makes a bigger tow both ways', () => {
  const duel = (aero: [number, number], strength = 0.1) => {
    const rules: Rules = { ...calm, tow: { strength }, setupCar: (ctx) => ({ ...calm.setupCar(ctx), aero: aero[ctx.index] }) };
    const most = [0, 0];
    const top = [0, 0];
    let lead = 0;
    let swaps = 0;
    const race = run(rules, 2, 6, ({ cars, t }) => {
      const now = cars[0].progress >= cars[1].progress ? 0 : 1;
      if (now !== lead && t > 20) swaps++;
      lead = now;
      for (const c of cars) {
        most[c.idx] = Math.max(most[c.idx], c.tow);
        top[c.idx] = Math.max(top[c.idx], c.v);
      }
    });
    race.dispose();
    return { most: Math.max(...most), top: Math.max(...top), swaps };
  };
  const equal = duel([1, 1]);
  assert.ok(equal.most > 0.05 && equal.most <= 0.1, `${equal.most}`);
  assert.ok(equal.top > calm.vehicle.maxSpeed * 1.01, 'faster than it can go alone');
  assert.ok(equal.swaps >= 1, 'the car behind gets past');
  assert.equal(duel([1, 1], 0).most, 0);
  const bigWake = duel([1.4, 1]);
  const bigGain = duel([1, 1.4]);
  assert.ok(bigWake.most > equal.most * 1.2, `${bigWake.most} against ${equal.most}`);
  assert.ok(bigGain.most > equal.most * 1.2, `${bigGain.most} against ${equal.most}`);
});

test('rolling: the body follows its rear axle, so the rear tyres barely slip in a slow corner', () => {
  const rear = pitRules.vehicle.wheelbase / 2;
  const slip = (rules: Rules) => {
    const angles: number[] = [];
    let last: { x: number; z: number } | undefined;
    run(rules, 1, 2, (race) => {
      const c = race.cars[0];
      const axle = { x: c.x - Math.sin(c.yaw) * rear, z: c.z - Math.cos(c.yaw) * rear };
      // Below about 20 m/s the painted body turns in too early: it aims at where its middle goes.
      if (last && c.state === 'drive' && c.v > 6 && c.v < 16) {
        const off = Math.atan2(axle.x - last.x, axle.z - last.z) - c.yaw;
        angles.push(Math.abs(Math.atan2(Math.sin(off), Math.cos(off))));
      }
      last = axle;
    });
    angles.sort((a, b) => a - b);
    return angles[Math.floor(angles.length * 0.95)];
  };
  const painted = slip(calm);
  const rolls = slip({ ...calm, rolling: {} });
  assert.ok(rolls < 0.05, 'the rear tyres slip ' + rolls + ' rad');
  assert.ok(rolls < painted * 0.6, rolls + ' with rolling, ' + painted + ' without');
});

test('rolling: without the rule nothing changes; a slide is tail out only, and `catch` cuts it', () => {
  // The tail steps out half a radian, twenty seconds in.
  const biggest = (rules: Rules) => {
    let most = 0, back = 0, base = 0;
    const race = run(rules, 2, 2, (r) => {
      const c = r.cars[0];
      if (r.tick === 1200) { base = c.drift; Object.assign(c, { snapT: 1.5, snapAngle: 0.5 }); }
      if (c.snapT > 0) { most = Math.max(most, c.drift - base); back = Math.min(back, c.drift - base); }
    });
    return { most, back, sum: raceChecksum(race) };
  };
  const painted = biggest(calm);
  assert.equal(biggest({ ...calm, rolling: undefined }).sum, painted.sum);
  const caught = biggest({ ...calm, rolling: { catch: 0.12 } });
  assert.ok(painted.most > 0.3, 'the painted slide was only ' + painted.most);
  assert.ok(caught.most > 0.05 && caught.most <= 0.2, 'a caught slide reached ' + caught.most);
  const full = biggest({ ...calm, rolling: {} });
  assert.ok(full.most > 0.3, 'the full slide was only ' + full.most);
  assert.ok(painted.back < -0.08, 'the painted slide swung back only ' + painted.back);
  assert.ok(full.back > -0.08, 'the slide swung past straight by ' + full.back);
  assert.notEqual(caught.sum, painted.sum);
});
