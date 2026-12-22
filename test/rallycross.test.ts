/** The rallycross plug-in gives RallyX Manager's own races, bit for bit. The golden file comes from scripts/rallyx-golden.ts. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { before, test } from 'node:test';
import { Track, createRace, createRaceContext, initPhysics, raceChecksum, raceRecord, replayRace, step, type RaceContext, type TrackDef } from '../src/index.ts';
import { rallycross, type RallyRace } from '../src/rules/rallycross/index.ts';
import { engineDigest, timelineDigest, type Golden } from './digest.ts';

const read = (name: string) => JSON.parse(readFileSync(new URL(`./rallyx/${name}.json`, import.meta.url), 'utf8'));
const golden = read('golden') as { from: string; races: Golden[] };
const contexts = new Map<string, RaceContext>();
const contextFor = (id: string) => {
  let ctx = contexts.get(id);
  if (!ctx) contexts.set(id, (ctx = createRaceContext(new Track(read(id) as TrackDef), rallycross())));
  return ctx;
};
before(() => initPhysics());

for (const { track, setup, director: _d, ...want } of golden.races) {
  test(`${track}, seed ${setup.seed}, ${setup.entries.length} cars, ${setup.weather}: same as ${golden.from}`, () => {
    assert.deepEqual(engineDigest(contextFor(track), setup), want);
  });
}

test('a RallyX race stepped live is the same race too', () => {
  const { track, setup, director: _d, ...want } = golden.races[1];
  const race = createRace(contextFor(track), setup);
  while (!race.finished) step(race);
  assert.deepEqual(timelineDigest(race.timeline()), want);
});

test('live orders work in rallycross as well, and replay', () => {
  const { track, setup } = golden.races[1];
  const race = createRace(contextFor(track), setup) as RallyRace;
  // Whoever hasn't been yet: send them now.
  while (race.tick < 3300) step(race);
  const waiting = race.cars.filter((c) => !c.ext.jokerDone && c.path === 'main' && race.racing(c) && c.lap < setup.laps);
  assert.ok(waiting.length > 1);
  const sent = waiting[0];
  const { rejected } = step(race, [{ car: sent.idx, type: 'joker', value: 'take' }, { car: waiting[1].idx, type: 'aggression', value: 'clean' }, { car: 0, type: 'joker', value: 'maybe' }]);
  assert.equal(rejected.length, 1);
  while (!race.finished) step(race);
  assert.ok(sent.ext.jokerLap !== null && sent.ext.jokerLap < setup.laps, `took it on lap ${sent.ext.jokerLap}`);
  assert.equal(raceChecksum(replayRace(contextFor(track), raceRecord(race))), raceChecksum(race));
});
