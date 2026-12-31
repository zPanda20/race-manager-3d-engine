/** The keys and entries of a `LineBook`: what a line depends on as a short code, and the search's moves as bytes. */
import type { LineModel, Road } from './racingLine.ts';

/** Raise it when the search in racingLine.ts changes: old entries are then never found. */
const SEARCH = 1;

/**
 * A code of 16 hex digits for everything the search for a line looks at. Two different roads or cars get the same
 * one about once in 10^19. It is worked out from the exact bits, so it is the same in every browser.
 */
export function roadKey({ vehicle, surfaces, lines }: LineModel, road: Road): string {
  let a = 0x811c9dc5;
  let b = 0x9e3779b9;
  const word = (w: number) => {
    a = Math.imul(a ^ w, 0x01000193);
    a ^= a >>> 15;
    b = Math.imul((b << 13) | (b >>> 19), 0x5bd1e995) ^ Math.imul(w, 0xcc9e2d51);
    b ^= b >>> 16;
  };
  const numbers = (values: Float64Array) => {
    word(values.length);
    // The low half of each number first, on every machine a browser runs on.
    const words = new Uint32Array(values.buffer, values.byteOffset, values.length * 2);
    for (let i = 0; i < words.length; i++) word(words[i]);
  };
  const text = (value: string) => {
    word(value.length);
    for (let i = 0; i < value.length; i++) word(value.charCodeAt(i));
  };
  numbers(Float64Array.of(SEARCH, road.closed ? 1 : 0, lines?.fine ? 1 : 0, vehicle.maxSpeed, vehicle.accel, vehicle.downforce));
  for (const values of [road.xs, road.zs, road.txs, road.tzs, road.lo, road.hi]) numbers(values);
  // The surfaces in the order the road meets them, with where each run starts.
  let last = '';
  road.surface.forEach((name, i) => {
    if (name === last) return;
    last = name;
    word(i);
    text(name);
    numbers(Float64Array.of(surfaces[name]?.grip ?? 0, surfaces[name]?.brake ?? 0));
  });
  const { slopes } = road;
  if (slopes) {
    for (const values of [slopes.climb, slopes.bank, slopes.dip, slopes.top]) numbers(values);
    if (slopes.lanes) {
      word(slopes.lanes.count);
      numbers(slopes.lanes.bank);
    }
  }
  return [a, b].map((half) => (half >>> 0).toString(16).padStart(8, '0')).join('');
}

/** Each move is 0 (leave it), 1 (to the right) or 2 (to the left): five to a byte. */
export function packMoves(moves: number[]): Uint8Array {
  const bytes = new Uint8Array(Math.ceil(moves.length / 5));
  moves.forEach((move, i) => (bytes[Math.floor(i / 5)] += move * [1, 3, 9, 27, 81][i % 5]));
  return bytes;
}

export function unpackMoves(bytes: Uint8Array): number[] {
  const moves: number[] = [];
  for (let byte of bytes) {
    for (let i = 0; i < 5; i++) {
      moves.push(byte % 3);
      byte = Math.floor(byte / 3);
    }
  }
  return moves;
}
