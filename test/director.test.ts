import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { before, test } from 'node:test';
import { DIRECTOR, Director, LiveDirector, Replays, buildCameraSpots, trackWorld, type DirectorConfig, type Shot } from '../src/director.ts';
import { TICK, TimelineBuffer, Track, createRace, createRaceContext, initPhysics, simulateRace, step, writeFrame, type TrackDef } from '../src/index.ts';
import { RALLYCROSS_DIRECTOR, rallycross } from '../src/rules/rallycross/index.ts';
import { directorDigest, type Golden } from './digest.ts';
import { pitRules } from './fixtures/pitRules.ts';
import { pitTrack } from './fixtures/pitTrack.ts';
import { pitSetup } from './fixtures/entries.ts';

const read = (name: string) => JSON.parse(readFileSync(new URL(`./rallyx/${name}.json`, import.meta.url), 'utf8'));
before(() => initPhysics());

const golden = read('golden') as { races: Golden[] };
for (const id of ['track-01', 'track-03', 'track-15', 'track-16']) {
  test(`${id}: same cameras, shots and replays as RallyX`, () => {
    const track = new Track(read(id) as TrackDef);
    const ctx = createRaceContext(track, rallycross());
    const spots = buildCameraSpots(track, trackWorld(track));
    for (const { setup, director: want } of golden.races.filter((r) => r.track === id)) {
      const tl = simulateRace(ctx, setup);
      const director = new Director(tl, track, spots, [2], RALLYCROSS_DIRECTOR);
      const replays = new Replays(tl, track, spots, director.moments, RALLYCROSS_DIRECTOR);
      assert.equal(directorDigest(spots, director, replays), want, `seed ${setup.seed}`);
    }
  });
}

/** An open-wheel game's own moments. */
const config: DirectorConfig = {
  ...DIRECTOR,
  moments: { ...DIRECTOR.moments, 'pit-stop': { score: 7, lead: 1, tail: 4, cams: { pit: 1, heli: 0.6 } } },
  events: { 'pit-in': (e, add) => add('pit-stop', e.t, e.cars[0]) },
};

test('a pit lane gets its own cameras, and a game its own moments', () => {
  const track = new Track(pitTrack);
  const spots = buildCameraSpots(track, trackWorld(track));
  assert.equal(spots.filter((s) => s.kind === 'pit').length, 2);
  assert.equal(spots.filter((s) => s.kind === 'start').length, 1);
  const tl = simulateRace(createRaceContext(track, pitRules), pitSetup(31, 6));
  const plan = new Director(tl, track, spots, [], config).plan(1);
  assert.ok(plan.some((s) => s.moment.kind === 'pit-stop'));
});

test('the live director works from what has arrived so far', () => {
  const track = new Track(pitTrack);
  const spots = buildCameraSpots(track, trackWorld(track));
  const race = createRace(createRaceContext(track, pitRules), pitSetup(32, 5), { frames: 'latest' });
  const buffer = new TimelineBuffer(race.info(), 4);
  buffer.addFrame(0, writeFrame(race));
  const live = new LiveDirector(buffer, track, spots, [], config);
  const shots: { shot: Shot; at: number }[] = [{ shot: live.shot, at: 0 }];
  while (!race.finished) {
    buffer.addEvents(step(race).events);
    if (race.tick % 4 === 0) buffer.addFrame(race.tick, writeFrame(race));
    const t = race.tick * TICK - 1.5;
    if (t < 0) continue;
    const shot = live.update(t, TICK);
    if (shot !== shots[shots.length - 1].shot) shots.push({ shot, at: t });
  }
  assert.equal(shots[0].shot.moment.kind, 'start');
  assert.ok(shots.length > 15, `${shots.length} shots`);
  shots.slice(1).forEach((s, i) => assert.ok(s.at - shots[i].at > 1.95, `a shot of ${s.at - shots[i].at} s`));
  assert.ok(shots.slice(1).every((s, i) => s.at - shots[i].at < 12), 'a shot went on for ever');
  const kinds = new Set(shots.map((s) => s.shot.moment.kind));
  assert.ok(kinds.has('pit-stop') && kinds.has('battle') && (kinds.has('overtake') || kinds.has('contact')), [...kinds].join());
  assert.ok(new Set(shots.map((s) => s.shot.cam)).size >= 3);
  // Never the same picture twice running.
  shots.slice(1).forEach(({ shot }, i) => assert.ok(shot.cam !== shots[i].shot.cam || shot.car !== shots[i].shot.car || shot.spot !== shots[i].shot.spot || shot.moment.kind !== shots[i].shot.moment.kind));
});
