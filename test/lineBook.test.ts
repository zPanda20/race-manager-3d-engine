import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildLines, Track, type LineBook, type LineModel } from '../src/index.ts';
import { packMoves, unpackMoves } from '../src/sim/lineBook.ts';
import { pitRules } from './fixtures/pitRules.ts';
import { pitTrack } from './fixtures/pitTrack.ts';

/** A book that keeps what it is given and counts what it could not find. */
function shelf(known = new Map<string, Uint8Array>()) {
  let missing = 0;
  const book: LineBook = {
    get: (key) => { const moves = known.get(key); if (!moves) missing++; return moves; },
    set: (key, moves) => { known.set(key, moves); },
  };
  return { book, known, missing: () => missing };
}
/** Everything about the lines but the road they lie on, to the last bit. */
const plain = (lines: unknown) => JSON.stringify(lines, (key, value) => key === 'path' ? undefined
  : value instanceof Float64Array ? [...new Uint32Array(value.slice().buffer)] : value);

test('a line out of a book is the line that was worked out, to the last bit', () => {
  const track = new Track(pitTrack);
  for (const lines of [undefined, { fine: true, commit: true }]) {
    const model: LineModel = { ...pitRules, lines };
    const without = plain(buildLines(model, track));
    const first = shelf();
    assert.equal(plain(buildLines(model, track, first.book)), without);
    assert.ok(first.missing() > 0 && first.known.size > 0);
    const second = shelf(first.known);
    assert.equal(plain(buildLines(model, new Track(pitTrack), second.book)), without);
    assert.equal(second.missing(), 0);
  }
});

test('another car or another road is not found in the book, and is worked out', () => {
  const { book, known } = shelf();
  buildLines(pitRules, new Track(pitTrack), book);
  const { vehicle } = pitRules;
  const cases: [LineModel, typeof pitTrack][] = [
    [{ ...pitRules, vehicle: { ...vehicle, accel: vehicle.accel * 1.0001 } }, pitTrack],
    [pitRules, { ...pitTrack, paths: { ...pitTrack.paths, main: { ...pitTrack.paths.main, width: 13.01 } } }],
  ];
  for (const [model, def] of cases) {
    const other = shelf(new Map(known));
    const track = new Track(def);
    assert.equal(plain(buildLines(model, track, other.book)), plain(buildLines(model, track)));
    assert.ok(other.missing() > 0);
  }
});

test('moves survive packing, five to a byte', () => {
  const moves = Array.from({ length: 23 }, (_, i) => (i * 7 + (i >> 2)) % 3);
  const bytes = packMoves(moves);
  assert.equal(bytes.length, 5);
  assert.deepEqual(unpackMoves(bytes).slice(0, 23), moves);
});

test('a place on a path is found as a search through all its samples finds it', () => {
  const track = new Track(pitTrack);
  for (const id of track.routes) {
    const path = track.paths[id];
    const places = [...path.ss];
    for (let s = -20; s < path.length + 20; s += 0.731) places.push(s);
    for (const place of places) {
      const s = path.wrap(place);
      let want = 0;
      while (want + 1 < path.count && path.ss[want + 1] <= s) want++;
      assert.equal(path.indexAt(place), want, `${id} at ${place}`);
    }
  }
});
