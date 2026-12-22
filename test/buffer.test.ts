import assert from 'node:assert/strict';
import { before, test } from 'node:test';
import { FRAME_TICKS, TICK, TimelineBuffer, Track, createRace, createRaceContext, initPhysics, sampleCar, sampleChannel, standingsAt, step, writeFrame, type RaceContext, type TimelineView } from '../src/index.ts';
import { pitRules } from './fixtures/pitRules.ts';
import { pitTrack } from './fixtures/pitTrack.ts';
import { pitSetup } from './fixtures/entries.ts';

let ctx: RaceContext;
before(async () => {
  await initPhysics();
  ctx = createRaceContext(new Track(pitTrack), pitRules);
});

test('a viewer fed frame by frame sees the race the recording shows', () => {
  const race = createRace(ctx, pitSetup(21, 4));
  // Everything a viewer gets goes over the wire as JSON, except the frames.
  const buffer = new TimelineBuffer(JSON.parse(JSON.stringify(race.info())));
  buffer.addFrame(0, writeFrame(race));
  const seen: [number, ReturnType<typeof view>][] = [];
  while (!race.finished) {
    const { events, tick } = step(race, race.tick === 1000 ? [{ car: 1, type: 'box' }] : []);
    buffer.addEvents(JSON.parse(JSON.stringify(events)));
    if (tick % FRAME_TICKS === 0) buffer.addFrame(tick, writeFrame(race));
    // 1.5 s behind live.
    const t = buffer.newest - 1.5;
    if (tick % 600 === 0) seen.push([t, view(buffer, t)]);
  }
  const whole = race.timeline();
  buffer.finish(whole.results, whole.endTime);
  for (const [t, was] of seen) assert.deepEqual(was, view(whole, t), `at ${t} s`);
  assert.deepEqual(view(buffer, whole.endTime), view(whole, whole.endTime));
  assert.equal(buffer.frameCount, whole.frameCount);
  assert.deepEqual(buffer.events, whole.events);
});

/** What is on screen: places, laps and where the cars are. The viewer works gaps out from the frames, so the next test has those. */
const view = (tl: TimelineView, t: number) => ({
  places: standingsAt(tl, t).map(({ gap, ...s }) => ({ ...s, known: gap !== null })),
  cars: Array.from({ length: tl.carCount }, (_, c) => sampleCar(tl, t, c)),
});

test('gaps measured by the viewer are the simulation\'s, to within a frame', () => {
  const race = createRace(ctx, pitSetup(22, 3));
  const buffer = new TimelineBuffer(race.info(), 4);
  while (!race.finished) {
    if (race.tick % 4 === 0) buffer.addFrame(race.tick, writeFrame(race));
    step(race);
  }
  const whole = race.timeline();
  for (const t of [20, 45, 70]) {
    const a = standingsAt(whole, t);
    const b = standingsAt(buffer, t);
    a.forEach((s, i) => assert.ok(Math.abs((s.gap ?? 0) - (b[i].gap ?? 0)) < 5 * TICK, `at ${t} s, place ${i + 1}: ${s.gap} and ${b[i].gap}`));
  }
});

test('missed frames are bridged, late ones ignored', () => {
  const race = createRace(ctx, pitSetup(23), { frames: 'latest' });
  const [all, gappy] = [new TimelineBuffer(race.info()), new TimelineBuffer(race.info())];
  while (race.tick < 1200) {
    step(race);
    if (race.tick % 2) continue;
    const frame = writeFrame(race);
    all.addFrame(race.tick, frame);
    if (race.tick % 20 < 14) gappy.addFrame(race.tick, frame);
  }
  gappy.addFrame(600, new Float32Array(10 * all.stride));
  for (let t = 5; t < 19; t += 0.31) {
    const [a, b] = [sampleCar(all, t, 3), sampleCar(gappy, t, 3)];
    assert.ok(Math.hypot(a.x - b.x, a.z - b.z) < 0.5, `${Math.hypot(a.x - b.x, a.z - b.z)} m off at ${t} s`);
    assert.equal(sampleChannel(gappy, t, 3, 'mode'), 1);
  }
  race.dispose();
});

test('someone who joins late gets the standings and the gaps', () => {
  const race = createRace(ctx, pitSetup(24), { frames: 'latest' });
  step(race, [], 3000 * TICK);
  const past = race.timeline();
  const buffer = new TimelineBuffer(race.info(), 4, { events: past.events, firstReach: past.firstReach });
  while (race.tick < 3300) {
    if (race.tick % 4 === 0) buffer.addFrame(race.tick, writeFrame(race));
    step(race);
  }
  assert.equal(buffer.from, 50);
  const st = standingsAt(buffer, 53);
  assert.equal(st.length, 10);
  assert.ok(st.slice(1).every((s) => s.finished || (s.gap !== null && s.gap > 0 && s.gap < 30)), JSON.stringify(st.map((s) => s.gap)));
  race.dispose();
});
