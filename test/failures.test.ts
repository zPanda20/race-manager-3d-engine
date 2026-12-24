import assert from 'node:assert/strict';
import { before, test } from 'node:test';
import { Track, createRace, createRaceContext, defaultFailures, initPhysics, raceChecksum, step, type RaceContext, type RulesPlugin } from '../src/index.ts';
import { pitSetup } from './fixtures/entries.ts';
import { pitRules, type PitCar, type PitState } from './fixtures/pitRules.ts';
import { pitTrack } from './fixtures/pitTrack.ts';

before(initPhysics);

const withRisk = (engineRisk?: number): RaceContext => {
  const rules: RulesPlugin<PitCar, PitState> = { ...pitRules, setupCar: (ctx) => ({ ...pitRules.setupCar(ctx), ...(engineRisk !== undefined && { engineRisk }) }) };
  return createRaceContext(new Track(pitTrack), rules);
};

/** How often each kind of failure happens to cars that never move, with a very high failure rate. */
function failures(engineRisk: number | undefined, punctured = false) {
  const ctx = withRisk(engineRisk);
  const race = createRace(ctx, pitSetup(7, 5, 10)) as any;
  race.rules = { ...race.rules, knobs: { ...race.rules.knobs, failureRate: 20, damageFailureFactor: 0 } };
  let draws = 0;
  const { rng } = race;
  race.rng = () => (draws++, rng());
  const count = { puncture: 0, engine: 0, retired: 0 };
  race.fail = (_car: unknown, kind: keyof typeof count) => count[kind]++;
  for (const car of race.cars) Object.assign(car, { lap: 1, damage: 0, puncture: punctured });
  const checks = 20000;
  for (let i = 0; i < checks; i++) defaultFailures(race);
  return { ...count, draws, checks: checks * race.cars.length };
}

const near = (a: number, b: number, what: string) => assert.ok(Math.abs(a / b - 1) < 0.06, `${what}: ${a}, not about ${b}`);

test('engineRisk scales engine failures and retirements, and not punctures', () => {
  const usual = failures(undefined);
  assert.ok(usual.retired > 1500);
  for (const risk of [0.6, 1.25, 3]) {
    const f = failures(risk);
    near(f.puncture, usual.puncture, `punctures at ${risk}`);
    near(f.engine, usual.engine * risk, `engine failures at ${risk}`);
    near(f.retired, usual.retired * risk, `retirements at ${risk}`);
    // One draw for each check, and another for each failure, as ever.
    assert.equal(f.draws, f.checks + f.puncture + f.engine + f.retired);
  }
  const never = failures(0);
  assert.deepEqual([never.engine, never.retired], [0, 0]);
  near(never.puncture, usual.puncture, 'punctures at 0');
});

test('a car with a puncture has only engine failures and retirements left, and all of them scale', () => {
  const usual = failures(undefined, true);
  const risky = failures(1.25, true);
  assert.equal(usual.puncture + risky.puncture, 0);
  near(risky.engine, usual.engine * 1.25, 'engine failures');
  near(risky.retired, usual.retired * 1.25, 'retirements');
  assert.equal(failures(0, true).engine, 0);
});

test('a race with an engineRisk of 1 is the same race as one without, bit for bit', () => {
  const run = (risk?: number) => {
    const race = createRace(withRisk(risk), pitSetup(3, 3, 8));
    for (let i = 0; i < 60 * 60; i++) step(race);
    return raceChecksum(race);
  };
  assert.equal(run(1), run());
});

test('an impossible engineRisk is refused', () => {
  for (const risk of [-1, NaN, Infinity]) assert.throws(() => createRace(withRisk(risk), pitSetup(1)), /engineRisk of 0 or more/);
});
