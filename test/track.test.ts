import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Track, checkTrack, createRng, dmath, type TrackDef } from '../src/index.ts';
import { pitTrack } from './fixtures/pitTrack.ts';

const track = new Track(pitTrack);

test('the random numbers never change: every saved race depends on them', () => {
  const rng = createRng(12345);
  assert.deepEqual([rng(), rng(), rng()], [0.9797282677609473, 0.3067522644996643, 0.484205421525985]);
  assert.equal(createRng(1).state(), 1);
});

test('dmath agrees with Math to within rounding', () => {
  for (let x = -20; x < 20; x += 0.37) {
    for (const f of ['sin', 'cos', 'atan', 'exp'] as const) {
      const want = Math[f](x);
      assert.ok(Math.abs(dmath[f](x) - want) <= 1e-14 * Math.max(1, Math.abs(want)), `${f}(${x})`);
    }
    assert.ok(Math.abs(dmath.atan2(x, 3 - x) - Math.atan2(x, 3 - x)) < 1e-14);
  }
});

test('a point beside the road projects back to where it came from', () => {
  for (const id of track.routes) {
    const path = track.paths[id];
    for (let s = 5; s < path.length - 5; s += 37) {
      const [x, z] = path.pointAt(s, 3);
      const p = path.project(x, z);
      assert.ok(Math.abs(p.s - s) < 0.6 && Math.abs(p.lateral - 3) < 0.05, `${id} at ${s}: ${JSON.stringify(p)}`);
    }
  }
});

test('any open route is a branch, and one beside the start line knows where the line is', () => {
  assert.deepEqual(track.routes, ['main', 'pit']);
  const pit = track.branch('pit')!;
  assert.ok(Math.abs(track.lapLength - pit.out.mainS - 200) < 1);
  assert.ok(Math.abs(pit.in.mainS - 190) < 1);
  assert.ok(Math.abs(pit.bypassed - 390) < 1);
  assert.ok(Math.abs(track.paths.pit.pointAt(pit.lineAt!)[0]) < 3);
  assert.equal(track.startJoin, null);
});

test('the grid stands behind the line, pole first', () => {
  const slots = track.gridSlots();
  assert.equal(slots.length, 12);
  assert.ok(slots[0].x < 0 && slots[0].x > -10 && slots[11].x < slots[0].x);
});

test('a track that can\'t work says why', () => {
  const broken = (change: Partial<TrackDef>) => () => checkTrack({ ...pitTrack, ...change });
  assert.throws(broken({ paths: {} as TrackDef['paths'] }), /"test-pits".*"main"/);
  assert.throws(broken({ paths: { ...pitTrack.paths, pit: { ...pitTrack.paths.pit!, closed: true } } }), /"pit" must be open/);
  assert.throws(broken({ grid: { ...pitTrack.grid, path: 'start' } }), /grid\.path/);
});

test('a road can change width along the way, also over the start line', () => {
  const lap = track.lapLength;
  const { main } = new Track({ ...pitTrack, paths: { ...pitTrack.paths, main: { ...pitTrack.paths.main, widths: [[100, 12], [200, 18], [lap - 100, 18]] } } }).paths;
  const width = (s: number) => main.halfAt(s) * 2;
  assert.ok(Math.abs(width(150) - 15) < 0.1);
  assert.equal(width(400), 18);
  assert.ok(Math.abs(width(0) - 15) < 0.1 && Math.abs(width(lap - 50) - 16.5) < 0.1);
  assert.equal(track.paths.main.halfAt(150), pitTrack.paths.main.width / 2);
  for (const widths of [[[100, 0]], [[200, 12], [100, 12]]] as [number, number][][]) {
    assert.throws(() => checkTrack({ ...pitTrack, paths: { ...pitTrack.paths, main: { ...pitTrack.paths.main, widths } } }), /widths/);
  }
});

test('a road that is not raced on shapes the ground, and is no route', () => {
  const [x, z] = track.paths.main.pointAt(0, -60);
  const road = { closed: false, width: 14, points: [0, 10, 20, 30, 40].map((d): [number, number] => [x + d, z]) };
  const elevation = { ...pitTrack.elevation, profiles: { ...pitTrack.elevation.profiles, oval: [5, 5] } };
  const both = new Track({ ...pitTrack, elevation, roads: { oval: road } });
  assert.deepEqual(both.routes, track.routes);
  assert.equal(both.branches.length, track.branches.length);
  assert.ok(Math.abs(both.heightAt(x + 20, z) - 5) < 0.3);
  assert.ok(both.roadDistance(x + 20, z) < -6);
  assert.throws(() => checkTrack({ ...pitTrack, roads: { pit: road } }), /name of a route/);
});
