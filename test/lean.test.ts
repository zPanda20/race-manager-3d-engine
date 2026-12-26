import assert from 'node:assert/strict';
import { before, test } from 'node:test';
import { Track, createRace, createRaceContext, initPhysics, raceChecksum, step, type Race, type RulesPlugin } from '../src/index.ts';
import { pitSetup } from './fixtures/entries.ts';
import { pitRules, type PitCar, type PitState } from './fixtures/pitRules.ts';
import { pitTrack } from './fixtures/pitTrack.ts';

const track = new Track(pitTrack);
before(initPhysics);

/** Two cars side by side on the straight, held there. Car 0 leans on car 1 for `seconds`, if `by` isn't null. */
function sideBySide(by: number | null, seconds = 2) {
  const SPEED = 30;
  let from = Infinity;
  const rules: RulesPlugin<PitCar, PitState> = {
    ...pitRules,
    knobs: { ...pitRules.knobs, mistakeRate: 0, failureRate: 0, spinChance: 0 },
    drive(race, car, target) {
      const [a, b] = race.cars as [Race['cars'][0], Race['cars'][0]];
      // Whoever is ahead waits for the other.
      const lead = car.progress - (car === a ? b : a).progress;
      target.v = Math.min(target.v, SPEED - Math.max(-2, Math.min(2, lead)));
      target.follow = false;
      target.d = car === a ? -1.5 : 1.5;
      if (race.t >= from && car === a && by !== null) target.lean = { car: 1, by };
    },
  };
  const race = createRace<PitCar, PitState>(createRaceContext(track, rules), pitSetup(1, 3, 2), { frames: 'none' });
  const [a, b] = race.cars;
  const ready = () => a.lap >= 1 && a.path === 'main' && a.s > 20 && a.s < 60 && Math.abs(a.progress - b.progress) < 1;
  while (!ready()) {
    step(race);
    assert.ok(race.t < 200, 'they never got side by side');
  }
  from = race.t;
  let contacts = 0;
  const start = b.d;
  while (race.t < from + seconds) contacts += step(race).events.filter((e) => e.type === 'contact').length;
  return { race, a, b, contacts, moved: b.d - start };
}

test('without leaning, cars side by side stay clear of each other', () => {
  const { a, b, contacts, moved } = sideBySide(null);
  assert.equal(contacts, 0);
  assert.ok(Math.abs(moved) < 0.2, `moved ${moved} m`);
  assert.ok(b.d - a.d > pitRules.vehicle.width);
});

test('a car that leans pushes the other one over, and stays on the road', () => {
  const { race, a, b, moved } = sideBySide(1);
  assert.equal(a.leanOn, 1);
  assert.equal(b.leanOn, -1);
  assert.ok(moved > 0.5, `moved ${moved} m`);
  // The bodies touch.
  assert.ok(b.d - a.d < pitRules.vehicle.width + 0.15, `${b.d - a.d} m between the middles`);
  assert.ok(Math.abs(b.d) < track.paths.main.halfAt(b.s));
  assert.ok(race.cars.every((c) => c.state === 'drive'));
});

/** Where car 0 goes while car 1 is close beside it but not driving with it. `trouble` says how that came about. */
function besideTrouble(trouble: 'spin' | 'pit', by: number | null) {
  let leaning = false;
  const rules: RulesPlugin<PitCar, PitState> = {
    ...pitRules,
    knobs: { ...pitRules.knobs, mistakeRate: 0, failureRate: 0 },
    takeBranch: (_race, car) => trouble === 'pit' && car.idx === 1,
    drive(race, car, target) {
      const [a, b] = race.cars;
      const lead = car.progress - (car === a ? b : a).progress;
      target.v = Math.min(target.v, 20 - Math.max(-2, Math.min(2, lead)));
      // Side by side. The pit lane is on the right, and car 1 finds its own way there.
      target.follow = false;
      if (car === a) target.d = trouble === 'pit' ? 1 : -1.5;
      else if (trouble === 'spin') target.d = 1.5;
      if (car === a && leaning && by !== null) target.lean = { car: 1, by };
    },
  };
  const race = createRace<PitCar, PitState>(createRaceContext(track, rules), pitSetup(1, 3, 2), { frames: 'none' });
  const [a, b] = race.cars;
  const way: number[] = [];
  let near = 0;
  while (race.t < 200 && way.length < 180) {
    if (!leaning && a.lap >= 1 && Math.abs(a.progress - b.progress) < 1) {
      if (trouble === 'pit') leaning = b.path === 'pit';
      else if (a.s > 20 && a.s < 60) {
        race.startSpin(b, 4);
        leaning = true;
      }
    }
    step(race);
    if (!leaning) continue;
    way.push(a.d);
    const [x, z] = [b.x - a.x, b.z - a.z];
    if (Math.abs(x * a.tx + z * a.tz) < pitRules.vehicle.length && Math.abs(x * -a.tz + z * a.tx) < 8) near++;
  }
  assert.ok(near > 10, `they were only close for ${near} ticks`);
  return way;
}

test('nobody leans on a car that spins', () => {
  assert.deepEqual(besideTrouble('spin', 1), besideTrouble('spin', null));
});

test('nobody leans on a car on another path', () => {
  assert.deepEqual(besideTrouble('pit', 1), besideTrouble('pit', null));
});

test('naming a car that is not alongside changes nothing', () => {
  const run = (rules: typeof pitRules) => {
    const race = createRace<PitCar, PitState>(createRaceContext(track, rules), pitSetup(3, 2), { frames: 'none' });
    while (race.t < 60) step(race);
    return race;
  };
  // The first car asks for the last one, which is never beside it here.
  const asks = { ...pitRules, drive: (...[race, car, target]: Parameters<NonNullable<typeof pitRules.drive>>) => {
    pitRules.drive!(race, car, target);
    if (car.idx === 0 && Math.abs(race.cars[9].progress - car.progress) > 20) target.lean = { car: 9, by: 1 };
  } };
  assert.equal(raceChecksum(run(asks)), raceChecksum(run(pitRules)));
});

test('rules that never lean race exactly as they did in v0.5.0', () => {
  const race = createRace<PitCar, PitState>(createRaceContext(track, pitRules), pitSetup(7, 5), { frames: 'none' });
  while (!race.finished) step(race);
  // Made with v0.5.0. Change it only together with how every race comes out.
  assert.equal(raceChecksum(race), '338b29498b340847');
});
