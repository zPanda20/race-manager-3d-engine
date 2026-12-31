/**
 * The ideal racing line for a route, its curvature, a braking-aware speed
 * cap along it, and the list of corners. Computed once per track.
 *
 * Everything is indexed by the route's centreline samples (about 1 m apart),
 * so a car at centreline distance s looks up index path.indexAt(s).
 */
import type { Branch, Track } from '../track/track.ts';
import type { TrackPath } from '../track/trackPath.ts';
import type { PathId } from '../track/trackTypes.ts';
import type { SurfaceDef, SurfaceGrip, VehicleDef } from './types.ts';
import { G, bankAt, joinSlopes, measureSlopes, sidePull, tyreLoad, type Slopes } from './slopes.ts';
import { barriersOf, type RunoffWidth } from '../track/runoff.ts';
import * as D from '../math/dmath.ts';
import { roadKey, packMoves, unpackMoves } from './lineBook.ts';

/** What the lines are worked out for: the car and the surfaces it drives on. */
export interface LineModel {
  vehicle: VehicleDef;
  surfaces: Record<string, SurfaceDef>;
  /** Hills and banking count. See RulesPlugin. */
  slopes?: boolean;
  /** How much of the road the line uses. See RulesPlugin. */
  lines?: LineRules;
  /** Where the barriers stand, for `lines.kerbs`. See RulesPlugin. */
  runoff?: { width: RunoffWidth };
}

/**
 * How much of the road the racing line uses. Without it the line keeps a car's
 * centre 1.7 m inside the road's edge everywhere.
 */
export interface LineRules {
  /** Keep the middle of the car this far inside the road's edge (m). Default 1.7. Half the car's width puts its wheels on the edge. */
  edgeMargin?: number;
  /**
   * Let the line run over the kerbs of the lap where there is room beside the road, but not beside a wall. Needs
   * `runoff`, which says where the barriers are; without it every edge is a wall. Branches keep `edgeMargin`.
   */
  kerbs?: {
    /**
     * Where there is a kerb, the middle of the car comes this close to the road's edge (m). Less than half the
     * car's width puts the outer wheels on the kerb. Keep it above minus `runoff.kerb`, or the car counts as off the road.
     */
    margin: number;
    /** A barrier nearer the road's edge than this (m) is a wall: no kerb there. */
    room: number;
  };
  /**
   * Look for the line in finer steps too, which finds the short cuts through tight chicanes: about half a percent
   * of a lap, for twice the time to build the lines (about a second per km).
   */
  fine?: boolean;
  /**
   * A car on its line follows it right to the road's edge. Without this, drivers close on an edge with care, at
   * no more than twice the room left per second: on a line that crosses the road quickly, as into and through a
   * chicane, they turn in late, stay up to a metre short of the apex and of the exit kerb, and lose speed for
   * being off the line. A car that is beside its line, nearer the edge, still takes that care.
   */
  commit?: boolean;
}

/** Keep the line this far from the road edge (m), unless the rules say otherwise. */
export const EDGE_MARGIN = 1.7;
/** The margin changes by this much per metre of road at most (m/m), where a kerb starts or ends. */
const MARGIN_RAMP = 0.04;

/** A stretch of road to find a line along: a route, or one route running on into another. */
export interface Road {
  closed: boolean;
  count: number;
  xs: Float64Array;
  zs: Float64Array;
  txs: Float64Array;
  tzs: Float64Array;
  /** Surface name per sample. */
  surface: string[];
  /** How far left and right of the centreline the line may go, per sample. */
  lo: Float64Array;
  hi: Float64Array;
  /** Hills and banking, for rules that want them. */
  slopes: Slopes | null;
}

/**
 * What the slow search for a line decided, kept so that it never has to be done twice. The key stands for everything
 * the search looks at (the road, the car, the surfaces, `lines`), so an entry can't be used for anything else: when
 * one of them changes, the key is not found, and the line is searched for as usual. An entry is one or two kB.
 */
export interface LineBook {
  get(key: string): Uint8Array | undefined;
  /** Called with each line that was not in the book, after it was searched for. */
  set?(key: string, moves: Uint8Array): void;
}

export interface Corner {
  /** Centreline distances. */
  entry: number;
  apex: number;
  exit: number;
  /** +1 right-hander, -1 left-hander. */
  dir: number;
  /** Tightest radius on the line (m). */
  radius: number;
}

export interface RacingLine {
  pathId: PathId;
  path: TrackPath;
  /** Ideal lateral offset (m, right of the centreline) per sample. */
  d: Float64Array;
  /** Curvature of the line itself per sample (1/m, + = right). */
  k: Float64Array;
  /** Surface name per sample. */
  surface: string[];
  /** Speed cap per sample (m/s): cornering limit, with braking zones before corners. */
  vCap: Float64Array;
  corners: Corner[];
  /** How far the line moves sideways per metre of route (m/m), per sample. */
  slope: Float64Array;
  /** The road's hills and banking, for rules that want them. */
  slopes: Slopes | null;
}

/**
 * The lateral offsets that make the route as straight as the road allows: wide
 * on the way in, clipping the inside at the apex, and running out wide again.
 *
 * It minimises the summed squared bend (the second difference of the line's
 * points), each point sliding across the road between the edges. Neighbours
 * only pass information a step at a time, so it solves on widely spaced
 * stations first and refines. (Relaxing each point towards the middle of its
 * neighbours instead gives the shortest way round, which hugs the inside from
 * corner entry to exit.) Open routes are free to start and end anywhere on the
 * road.
 */
function smoothLine(path: Road): Float64Array {
  const n = path.count;
  const closed = path.closed;
  let d = path.lo.map((lo, i) => Math.max(lo, Math.min(path.hi[i], 0)));
  for (const spacing of [16, 8, 4, 2, 1]) {
    // Stations: sample indices about `spacing` apart.
    const m = closed ? Math.round(n / spacing) : Math.round((n - 1) / spacing) + 1;
    const at = Array.from({ length: m }, (_, j) => Math.round(closed ? (j * n) / m : (j * (n - 1)) / (m - 1)));
    const px = new Float64Array(m);
    const pz = new Float64Array(m);
    const e = new Float64Array(m);
    for (let j = 0; j < m; j++) {
      const i = at[j];
      e[j] = d[i];
      px[j] = path.xs[i] - path.tzs[i] * e[j];
      pz[j] = path.zs[i] + path.txs[i] * e[j];
    }
    const id = (j: number) => (closed ? (j + m) % m : j);
    for (let sweep = 0; sweep < 300; sweep++) {
      for (let j = 0; j < m; j++) {
        // The bends this point takes part in: at the point before, itself and the point after.
        let gx = 0;
        let gz = 0;
        let w = 0;
        for (let o = -1; o <= 1; o++) {
          if (!closed && (j + o < 1 || j + o > m - 2)) continue;
          const a = id(j + o - 1);
          const b = id(j + o);
          const c = id(j + o + 1);
          const f = o === 0 ? -2 : 1;
          gx += f * (px[a] - 2 * px[b] + px[c]);
          gz += f * (pz[a] - 2 * pz[b] + pz[c]);
          w += f * f;
        }
        const i = at[j];
        const rx = -path.tzs[i];
        const rz = path.txs[i];
        e[j] = Math.max(path.lo[i], Math.min(path.hi[i], e[j] - (1.5 * (gx * rx + gz * rz)) / w));
        px[j] = path.xs[i] + rx * e[j];
        pz[j] = path.zs[i] + rz * e[j];
      }
    }
    // Back to every sample.
    const next = new Float64Array(n);
    for (let j = 0; j < (closed ? m : m - 1); j++) {
      const i0 = at[j];
      const i1 = closed && j === m - 1 ? n : at[j + 1];
      const e1 = e[id(j + 1)];
      for (let i = i0; i < i1; i++) next[i] = e[j] + ((e1 - e[j]) * (i - i0)) / (i1 - i0);
    }
    if (!closed) next[n - 1] = e[m - 1];
    d = next;
  }
  return d;
}

/** Half-widths (m) and first step (m) of the nudges that fine-tune the line. */
const NUDGE_WIDTHS = [16, 30, 50];
const NUDGE_STEP = 1.6;
/** With `lines.fine`. */
const FINE_WIDTHS = [8, 16, 30, 50];

/**
 * The quickest line along a road. Starts from the smoothest line, then nudges
 * it sideways a stretch at a time, keeping what makes the run quicker: that
 * finds the apexes the smoothest line leaves room at. With a book that knows
 * the road, the same nudges are made without timing any of them.
 */
function quickestLine(model: LineModel, road: Road, book?: LineBook): Float64Array {
  const key = book ? roadKey(model, road) : '';
  const known = book?.get(key);
  const moves: number[] = known ? unpackMoves(known) : [];
  let at = 0;
  let best = smoothLine(road);
  let bestT = known ? 0 : timeAlong(model, road, best);
  const n = road.count;
  for (let step = NUDGE_STEP; step > 0.1; step /= 2) {
    for (const half of model.lines?.fine ? FINE_WIDTHS : NUDGE_WIDTHS) {
      // An open road's ends stay as they are: other roads carry on from there.
      const margin = road.closed ? 0 : half;
      for (let c = margin; c < n - margin; c += half / 2) {
        if (known) {
          const move = moves[at++];
          if (move) nudge(road, best, c, half, move === 1 ? step : -step);
          continue;
        }
        let move = 0;
        for (const amount of [step, -step]) {
          const d = best.slice();
          nudge(road, d, c, half, amount);
          const t = timeAlong(model, road, d);
          if (t < bestT - 1e-3) {
            best = d;
            bestT = t;
            move = amount > 0 ? 1 : 2;
            break;
          }
        }
        moves.push(move);
      }
    }
  }
  if (!known) book?.set?.(key, packMoves(moves));
  return best;
}

/** Move a line sideways around sample `c`, most in the middle and nothing `half` samples away. */
function nudge(road: Road, d: Float64Array, c: number, half: number, amount: number) {
  const n = road.count;
  for (let o = -half + 1; o < half; o++) {
    const i = (c + o + n) % n;
    const f = 1 - (o / half) * (o / half);
    d[i] = Math.max(road.lo[i], Math.min(road.hi[i], d[i] + amount * f * f));
  }
}

/** A route as a road, with the line free to use all of its width up to the margin. `slopes`: if they are known already. */
function roadOf(model: LineModel, track: Track, pathId: PathId, slopes = model.slopes ? measureSlopes(model, track, pathId) : null): Road {
  const path = track.paths[pathId];
  const { closed, count, xs, zs, txs, tzs } = path;
  const surface = Array.from(path.ss, (s) => track.surfaceAt(pathId, s));
  const { left, right } = margins(model, track, pathId);
  return { closed, count, xs, zs, txs, tzs, surface, lo: path.halves.map((half, i) => (left ? left[i] : EDGE_MARGIN) - half), hi: path.halves.map((half, i) => half - (right ? right[i] : EDGE_MARGIN)), slopes };
}

/** How far inside each edge the line stays, per sample. Null: EDGE_MARGIN everywhere. */
function margins(model: LineModel, track: Track, pathId: PathId): { left: Float64Array | null; right: Float64Array | null } {
  const rules = model.lines;
  if (!rules) return { left: null, right: null };
  const path = track.paths[pathId];
  const n = path.count;
  const usual = rules.edgeMargin ?? EDGE_MARGIN;
  const side = (beside: Float64Array | null) => {
    const m = new Float64Array(n).fill(usual);
    if (!beside || !rules.kerbs || rules.kerbs.margin >= usual) return m;
    for (let i = 0; i < n; i++) if (beside[i] - path.halves[i] >= rules.kerbs.room) m[i] = rules.kerbs.margin;
    // Leave a kerb gradually, and well before the wall that ends it.
    const step = MARGIN_RAMP * (path.length / n);
    for (let pass = 0; pass < (path.closed ? 2 : 1); pass++) {
      for (let i = 1; i < n + (path.closed ? 1 : 0); i++) m[i % n] = Math.min(usual, Math.max(m[i % n], m[i - 1] - step));
      for (let i = n - 2 + (path.closed ? 1 : 0); i >= 0; i--) m[i] = Math.min(usual, Math.max(m[i], m[(i + 1) % n] - step));
    }
    return m;
  };
  const barriers = pathId === 'main' && rules.kerbs && model.runoff ? barriersOf(track, model.runoff.width) : null;
  return { left: side(barriers && barriers.left), right: side(barriers && barriers.right) };
}

/** The racing line for a route on its own. */
function buildRacingLine(model: LineModel, track: Track, pathId: PathId, book?: LineBook): RacingLine {
  const road = roadOf(model, track, pathId);
  const d = quickestLine(model, road, book);
  return finish(track.paths[pathId], pathId, road, d, speeds(model, road, d));
}

/** How far past the merge (m) a car from a branch has its own line, before it is on the lap's. */
export const REJOIN_LENGTH = 150;
/** The last of that (samples) is the lap's line exactly. */
const REJOIN_SETTLE = 10;

/**
 * A branch's line, and the line on the lap for a car coming back from it. They
 * are one line, found along the branch and on into the lap: a car comes back at
 * the speed and in the place that suit the next corner, rather than swerving
 * onto the lap's line at the merge.
 */
function buildBranchLines(model: LineModel, track: Track, branch: Branch, main: RacingLine, book?: LineBook): BranchLines {
  const a = roadOf(model, track, branch.id);
  const b = roadOf(model, track, 'main', main.slopes);
  const { road, on } = branchRoad(track, branch, a, b);
  for (let o = REJOIN_LENGTH - REJOIN_SETTLE; o < REJOIN_LENGTH; o++) road.lo[a.count + o] = road.hi[a.count + o] = main.d[on[o]];
  return splitBranch(model, branch, main, a, b, road, on, quickestLine(model, road, book));
}

/** A branch and the start of the lap after it as one road. `on` holds the lap's samples in it. */
function branchRoad(track: Track, branch: Branch, a: Road, b: Road): { road: Road; on: number[] } {
  const from = track.paths.main.indexAt(branch.in.mainS) + 1;
  const on = Array.from({ length: REJOIN_LENGTH }, (_, o) => (from + o) % b.count);
  const join = (p: Float64Array, q: Float64Array) => Float64Array.from([...p, ...on.map((i) => q[i])]);
  const road: Road = {
    closed: false,
    count: a.count + REJOIN_LENGTH,
    xs: join(a.xs, b.xs),
    zs: join(a.zs, b.zs),
    txs: join(a.txs, b.txs),
    tzs: join(a.tzs, b.tzs),
    surface: [...a.surface, ...on.map((i) => b.surface[i])],
    lo: join(a.lo, b.lo),
    hi: join(a.hi, b.hi),
    slopes: joinSlopes(a.slopes, b.slopes, on),
  };
  return { road, on };
}

/** Cut the line along that road back into the branch's and the lap's. */
function splitBranch(model: LineModel, branch: Branch, main: RacingLine, a: Road, b: Road, road: Road, on: number[], d: Float64Array, grip?: SurfaceGrip): BranchLines {
  const n = a.count;
  const from = on[0];
  const sp = speeds(model, road, d, grip, main.vCap[on[REJOIN_LENGTH - 1]]);
  const line = finish(branch.path, branch.id, a, d.slice(0, n), { k: sp.k.slice(0, n), vCap: sp.vCap.slice(0, n) });

  // The lap's line with that stretch put in.
  const rd = main.d.slice();
  const rk = main.k.slice();
  const rv = main.vCap.slice();
  on.forEach((i, o) => {
    rd[i] = d[n + o];
    rk[i] = sp.k[n + o];
    rv[i] = sp.vCap[n + o];
  });
  // Just before the merge, so that the slope at the merge comes out right.
  for (let o = 1; o <= 3; o++) rd[(from - o + b.count) % b.count] = d[n] - o * (d[n + 1] - d[n]);
  return { line, rejoin: finish(main.path, 'main', b, rd, { k: rk, vCap: rv }) };
}

interface BranchLines {
  line: RacingLine;
  rejoin: RacingLine;
}

/** Every line on a track. */
export interface TrackLines {
  /** By route. */
  lines: Record<PathId, RacingLine>;
  /** By branch: the lap's line for a car that has just come back from it. Used for REJOIN_LENGTH m past the merge. */
  rejoin: Record<PathId, RacingLine>;
}

/** Work out every line on a track for a dry road. This is the slow part of setting up a race: about half a second per km, or a few hundredths with a book that knows them. */
export function buildLines(model: LineModel, track: Track, book?: LineBook): TrackLines {
  const main = buildRacingLine(model, track, 'main', book);
  const lines: TrackLines['lines'] = { main };
  const rejoin: TrackLines['rejoin'] = {};
  for (const b of track.branches) {
    const built = buildBranchLines(model, track, b, main, book);
    lines[b.id] = built.line;
    rejoin[b.id] = built.rejoin;
  }
  if (track.paths.start) lines.start = buildRacingLine(model, track, 'start', book);
  return { lines, rejoin };
}

/** The same lines with the speeds for another amount of grip. Quick: the lines themselves stay where they are. */
export function withGrip(model: LineModel, track: Track, dry: TrackLines, grip: SurfaceGrip): TrackLines {
  const regrip = (id: PathId): RacingLine => ({ ...dry.lines[id], vCap: speeds(model, roadOf(model, track, id, dry.lines[id].slopes), dry.lines[id].d, grip).vCap });
  const main = regrip('main');
  const lines: TrackLines['lines'] = { main };
  const rejoin: TrackLines['rejoin'] = {};
  for (const branch of track.branches) {
    const a = roadOf(model, track, branch.id, dry.lines[branch.id].slopes);
    const b = roadOf(model, track, 'main', dry.lines.main.slopes);
    const { road, on } = branchRoad(track, branch, a, b);
    const d = Float64Array.from([...dry.lines[branch.id].d, ...on.map((i) => dry.rejoin[branch.id].d[i])]);
    const back = splitBranch(model, branch, main, a, b, road, on, d, grip);
    lines[branch.id] = back.line;
    rejoin[branch.id] = back.rejoin;
  }
  if (track.paths.start) lines.start = regrip('start');
  return { lines, rejoin };
}

/** Curvature and speed cap along a line, with a share of the dry grip. */
function speeds(model: LineModel, path: Road, d: Float64Array, grip?: SurfaceGrip, endSpeed = model.vehicle.maxSpeed): { k: Float64Array; vCap: Float64Array } {
  const n = path.count;
  const { closed, slopes } = path;
  const { vehicle, surfaces } = model;
  const vMax = vehicle.maxSpeed;
  // Per surface: cornering grip and braking, with this much of the dry grip.
  const feel: Record<string, { mu: number; brake: number }> = {};
  for (const [name, def] of Object.entries(surfaces)) feel[name] = { mu: def.grip * (grip?.[name] ?? 1), brake: def.brake * (grip?.[name] ?? 1) };
  const at = (i: number) => {
    const f = feel[path.surface[i]];
    if (!f) throw new Error(`the rules have no surface "${path.surface[i]}"`);
    return f;
  };
  const wrap = (i: number) => (closed ? ((i % n) + n) % n : Math.max(0, Math.min(n - 1, i)));

  // Line points, their spacing and curvature.
  const px = new Float64Array(n);
  const pz = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    px[i] = path.xs[i] - path.tzs[i] * d[i];
    pz[i] = path.zs[i] + path.txs[i] * d[i];
  }
  // Curvature of the circle through each point and its neighbours 4 samples away.
  const k = new Float64Array(n);
  const W = 4;
  for (let i = closed ? 0 : W; i < (closed ? n : n - W); i++) {
    const a = wrap(i - W);
    const b = wrap(i + W);
    const ax = px[i] - px[a];
    const az = pz[i] - pz[a];
    const bx = px[b] - px[i];
    const bz = pz[b] - pz[i];
    const cx = ax + bx;
    const cz = az + bz;
    const l = Math.sqrt((ax * ax + az * az) * (bx * bx + bz * bz) * (cx * cx + cz * cz));
    k[i] = l > 0.1 ? (2 * (ax * bz - az * bx)) / l : 0;
  }

  // Speed cap: cornering limit, then a backward braking pass.
  const vCap = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const { mu } = at(i);
    // v² k = mu g (1 + downforce v²), solved for v. With enough downforce a gentle bend has no limit.
    // Banking (`help`, + towards the inside) pulls the car round and turns some of the bend into
    // grip; a dip presses it onto the road and a crest does the opposite.
    const kk = Math.abs(k[i]);
    const help = slopes ? Math.max(0.05 - mu, Math.sign(k[i]) * bankAt(slopes, i, d[i])) : 0;
    const dip = slopes ? slopes.dip[i] : 0;
    const top = slopes ? slopes.top[i] : vMax;
    const bend = kk * (1 - mu * help) - mu * dip - mu * G * vehicle.downforce;
    vCap[i] = Math.min(top, kk > 1e-4 && bend > 0 ? Math.sqrt(((mu + help) * G) / bend) : top);
  }
  if (!closed) vCap[n - 1] = Math.min(vCap[n - 1], endSpeed);
  const passes = closed ? 2 : 1;
  for (let p = 0; p < passes; p++) {
    for (let j = n - 2 + (closed ? 1 : 0); j >= 0; j--) {
      const i = wrap(j);
      const next = wrap(i + 1);
      if (!closed && i === n - 1) continue;
      const ds = D.hypot(px[next] - px[i], pz[next] - pz[i]);
      // Trail braking: grip spent on turning isn't there for slowing down.
      const { mu, brake: full } = at(i);
      const v2 = D.sqr(vCap[next]);
      const load = tyreLoad(vehicle, v2, slopes, i);
      const turning = Math.min(1, sidePull(v2, k[i], slopes, i, d[i]) / (mu * G * load));
      const tyres = full * Math.max(0.3, Math.sqrt(1 - turning * turning)) * load;
      // A climb helps to slow down, a descent works against it.
      const brake = slopes ? Math.max(0, tyres + G * slopes.climb[i]) : tyres;
      vCap[i] = Math.min(vCap[i], Math.sqrt(v2 + 2 * brake * ds));
    }
  }

  return { k, vCap };
}

/** Add what the sim needs besides the speeds: the corners, and how the line moves across the road. */
function finish(path: TrackPath, pathId: PathId, { surface, slopes }: Pick<Road, 'surface' | 'slopes'>, d: Float64Array, { k, vCap }: { k: Float64Array; vCap: Float64Array }): RacingLine {
  const n = path.count;
  const closed = path.closed;
  const wrap = (i: number) => (closed ? ((i % n) + n) % n : Math.max(0, Math.min(n - 1, i)));

  // Corners: runs where the line is meaningfully curved.
  const corners: Corner[] = [];
  const K_IN = 1 / 45;
  let i = 0;
  // On a closed loop, start scanning from a straight bit so no corner is split.
  let start = 0;
  if (closed) {
    for (let j = 0; j < n; j++) if (Math.abs(k[j]) < K_IN / 2) { start = j; break; }
  }
  while (i < n) {
    const a = wrap(start + i);
    if (Math.abs(k[a]) >= K_IN) {
      const dir = Math.sign(k[a]);
      let j = i;
      let apex = a;
      while (j < n && Math.abs(k[wrap(start + j)]) >= K_IN * 0.6 && Math.sign(k[wrap(start + j)]) === dir) {
        if (Math.abs(k[wrap(start + j)]) > Math.abs(k[apex])) apex = wrap(start + j);
        j++;
      }
      if (j - i >= 4) {
        corners.push({ entry: path.ss[a], apex: path.ss[apex], exit: path.ss[wrap(start + j - 1)], dir, radius: 1 / Math.abs(k[apex]) });
      }
      i = j + 1;
    } else i++;
  }
  corners.sort((x, y) => x.entry - y.entry);

  const slope = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const a = wrap(i - 2);
    const b = wrap(i + 2);
    slope[i] = (d[b] - d[a]) / (closed ? 4 * (path.length / n) : path.ss[b] - path.ss[a]);
  }

  return { pathId, path, d, k, surface, vCap, corners, slope, slopes };
}

/** Time for a run along a line: from a flying start on a lap, from a standstill on an open road. */
function timeAlong(model: LineModel, path: Road, d: Float64Array): number {
  const { vCap } = speeds(model, path, d);
  const vMax = model.vehicle.maxSpeed;
  const accel = model.vehicle.accel * (7 / 8.2);
  const n = path.count;
  let v = path.closed ? vCap[0] : 0;
  let t = 0;
  for (let i = 0; i < n - (path.closed ? 0 : 1); i++) {
    const next = (i + 1) % n;
    // Along the line itself: the inside of a corner is shorter.
    const ds = D.hypot(
      path.xs[next] - path.tzs[next] * d[next] - path.xs[i] + path.tzs[i] * d[i],
      path.zs[next] + path.txs[next] * d[next] - path.zs[i] - path.txs[i] * d[i],
    );
    const pull = path.slopes ? G * path.slopes.climb[i] : 0;
    const vNext = Math.min(vCap[next], Math.sqrt(Math.max(0, v * v + 2 * (accel * (1 - D.sqr(v / vMax)) - pull) * ds)));
    t += ds / Math.max(1, (v + vNext) / 2);
    v = vNext;
  }
  return t;
}
