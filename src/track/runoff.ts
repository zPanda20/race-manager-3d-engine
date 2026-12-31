/**
 * The ground beside the lap and the barriers behind it, for rules that let cars
 * leave the road (`runoff`). The simulation and the renderer both build them
 * from here, so a car stops at the barrier people see.
 */
import type { Track } from './track.ts';

/** Which side of the lap: +1 right of the direction of travel, -1 left. */
export type Side = 1 | -1;

/** How much room there is from the road's edge to the barrier (m) at distance `s` along the lap. Rules decide it. */
export type RunoffWidth = (track: Track, s: number, side: Side) => number;

/** What the barrier is made of at distance `s` along the lap: a name the rules know, or null for a plain wall. Rules decide it. */
export type BarrierKindAt = (track: Track, s: number, side: Side) => string | null;

/** Distance from the lap's centreline to the barrier (m), per centreline sample. Never less than half the road. */
export interface Barriers {
  left: Float64Array;
  right: Float64Array;
}

/** The barrier runs in or out by this much per metre at most, so there is no wall to hit head on. */
const FLARE = 0.25;
/** Share of the way to the centre of a bend that the ground inside it can take up. */
const INSIDE = 0.7;
/** Kept between a barrier and another road (m). */
const CLEAR = 0.6;
const CELL = 24;

/**
 * Where the barriers stand. `width` is what the rules would like. There is less
 * where another road is in the way: half the room between two parts of the lap,
 * and none of a branch (the pit lane keeps its own walls). Nor is there any on
 * or under a bridge.
 */
export function buildBarriers(track: Track, width: RunoffWidth): Barriers {
  const { main } = track.paths;
  const { count, xs, zs, txs, tzs, ss, ks } = main;

  // Points of every road by map square: `clear` is how near a barrier may come.
  const squares = new Map<string, { x: number; z: number; clear: number }[]>();
  const square = (v: number) => Math.floor(v / CELL);
  for (const id of track.routes) {
    if (id === 'start') continue;
    const path = track.paths[id];
    for (let i = 0; i < path.count; i++) {
      const clear = id === 'main' ? 0 : path.halves[i] + CLEAR;
      const key = `${square(path.xs[i])},${square(path.zs[i])}`;
      const at = { x: path.xs[i], z: path.zs[i], clear };
      const others = squares.get(key);
      if (others) others.push(at);
      else squares.set(key, [at]);
    }
  }
  /** Does this place, `r` from its own part of the lap, belong to it? */
  const free = (x: number, z: number, r: number): boolean => {
    const near = r - CLEAR;
    const reach = Math.max(near, CELL);
    for (let a = square(x - reach); a <= square(x + reach); a++) {
      for (let b = square(z - reach); b <= square(z + reach); b++) {
        for (const p of squares.get(`${a},${b}`) ?? []) {
          const d2 = (p.x - x) * (p.x - x) + (p.z - z) * (p.z - z);
          const min = p.clear || near;
          if (d2 < min * min) return false;
        }
      }
    }
    return true;
  };

  const build = (side: Side): Float64Array => {
    const out = new Float64Array(count);
    for (let i = 0; i < count; i++) {
      const half = main.halves[i];
      out[i] = half;
      if (track.levelOf('main', ss[i]) !== 0) continue;
      let most = half + Math.max(0, width(track, ss[i], side));
      if (ks[i] * side > 0) most = Math.min(most, INSIDE / Math.abs(ks[i]));
      for (let r = half + 0.5; r <= most; r += 0.5) {
        if (!free(xs[i] - tzs[i] * side * r, zs[i] + txs[i] * side * r, r)) break;
        out[i] = r;
      }
    }
    // Twice round each way, so that the start line is no different.
    for (let j = 1; j < 2 * count; j++) out[j % count] = Math.min(out[j % count], out[(j - 1) % count] + FLARE);
    for (let j = 2 * count - 1; j > 0; j--) out[(j - 1) % count] = Math.min(out[(j - 1) % count], out[j % count] + FLARE);
    return out;
  };
  return { left: build(-1), right: build(1) };
}

const built = new WeakMap<Track, WeakMap<RunoffWidth, Barriers>>();

/** The same, worked out once per track and width. */
export function barriersOf(track: Track, width: RunoffWidth): Barriers {
  let byWidth = built.get(track);
  if (!byWidth) built.set(track, (byWidth = new WeakMap()));
  let barriers = byWidth.get(width);
  if (!barriers) byWidth.set(width, (barriers = buildBarriers(track, width)));
  return barriers;
}

/** The kind of barrier per centreline sample: an index into `names`, or -1 for a plain wall. */
export interface BarrierKinds {
  names: string[];
  left: Int8Array;
  right: Int8Array;
}

const kinds = new WeakMap<Track, WeakMap<BarrierKindAt, BarrierKinds>>();

/** What every stretch of barrier is made of, asked once per track and function. */
export function barrierKindsOf(track: Track, at: BarrierKindAt): BarrierKinds {
  let byAt = kinds.get(track);
  if (!byAt) kinds.set(track, (byAt = new WeakMap()));
  let found = byAt.get(at);
  if (!found) {
    const { count, ss } = track.paths.main;
    const names: string[] = [];
    const build = (side: Side) =>
      Int8Array.from({ length: count }, (_, i) => {
        const name = at(track, ss[i], side);
        if (name === null) return -1;
        if (!names.includes(name)) names.push(name);
        return names.indexOf(name);
      });
    byAt.set(at, (found = { names, left: build(-1), right: build(1) }));
  }
  return found;
}
