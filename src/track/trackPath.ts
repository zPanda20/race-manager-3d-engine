/**
 * A track route (main lap, joker, start spur) as a dense polyline with
 * arc length, tangents and curvature. Plain maths: used by the simulation
 * and the renderer alike.
 *
 * Plan coordinates: x east, z south (down the drawing). For a direction of
 * travel t = (tx, tz), "right" is (-tz, tx), and positive curvature is a right
 * turn. Lateral offsets are measured to the right.
 */
import { catmullRom } from '../math/spline.ts';
import type { TrackPathDef } from './trackTypes.ts';
import * as D from '../math/dmath.ts';

export interface PathSample {
  x: number;
  z: number;
  /** Unit tangent (direction of travel). */
  tx: number;
  tz: number;
  /** Signed curvature (1/m), positive = turning right. */
  k: number;
}

export interface PathProjection {
  s: number;
  /** Signed distance to the right of the centreline (m). */
  lateral: number;
  /** Absolute distance from the centreline (m). */
  dist: number;
}

const STEP = 1; // metres between polyline samples

/** The width at s from [distance, width] pairs. `lap`: the length of a closed route, 0 for an open one. */
function widthOn(widths: [number, number][], s: number, lap: number): number {
  const next = widths.findIndex(([at]) => at > s);
  const last = widths.length - 1;
  let [a, b] = [widths[next - 1], widths[next]];
  if (next <= 0) {
    // Before the first pair or past the last one: round the start line, if there is a way round.
    if (lap === 0) return widths[next === 0 ? 0 : last][1];
    a = next === 0 ? [widths[last][0] - lap, widths[last][1]] : widths[last];
    b = next === 0 ? widths[0] : [widths[0][0] + lap, widths[0][1]];
  }
  return a[1] + ((b[1] - a[1]) * (s - a[0])) / (b[0] - a[0] || 1);
}

export class TrackPath {
  readonly closed: boolean;
  /** The usual width (m). Where it matters where on the route you are, use halfAt(). */
  readonly width: number;
  /** Half the road's width (m) at each sample. */
  readonly halves: Float64Array;
  readonly length: number;
  readonly count: number;
  readonly xs: Float64Array;
  readonly zs: Float64Array;
  /** Arc length at each sample. */
  readonly ss: Float64Array;
  readonly txs: Float64Array;
  readonly tzs: Float64Array;
  /** Curvature, smoothed over about ±4 m. */
  readonly ks: Float64Array;

  constructor(def: TrackPathDef) {
    this.closed = def.closed;
    this.width = def.width;
    const pts = catmullRom(def.points, def.closed, STEP);
    const n = pts.length;
    this.count = n;
    this.xs = new Float64Array(n);
    this.zs = new Float64Array(n);
    this.ss = new Float64Array(n);
    this.txs = new Float64Array(n);
    this.tzs = new Float64Array(n);
    this.ks = new Float64Array(n);
    let s = 0;
    for (let i = 0; i < n; i++) {
      this.xs[i] = pts[i][0];
      this.zs[i] = pts[i][1];
      if (i > 0) s += D.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
      this.ss[i] = s;
    }
    this.length = this.closed ? s + D.hypot(pts[0][0] - pts[n - 1][0], pts[0][1] - pts[n - 1][1]) : s;

    this.halves = new Float64Array(n).fill(def.width / 2);
    if (def.widths?.length) for (let i = 0; i < n; i++) this.halves[i] = widthOn(def.widths, this.ss[i], this.closed ? this.length : 0) / 2;

    const idx = (i: number) => (this.closed ? ((i % n) + n) % n : Math.max(0, Math.min(n - 1, i)));
    for (let i = 0; i < n; i++) {
      const a = idx(i - 1);
      const b = idx(i + 1);
      const dx = this.xs[b] - this.xs[a];
      const dz = this.zs[b] - this.zs[a];
      const l = D.hypot(dx, dz) || 1;
      this.txs[i] = dx / l;
      this.tzs[i] = dz / l;
    }
    // Curvature from the heading change over a ±4 m window.
    const W = 4;
    for (let i = 0; i < n; i++) {
      const a = idx(i - W);
      const b = idx(i + W);
      const h0 = D.atan2(this.tzs[a], this.txs[a]);
      const h1 = D.atan2(this.tzs[b], this.txs[b]);
      let dh = h1 - h0;
      while (dh > Math.PI) dh -= 2 * Math.PI;
      while (dh < -Math.PI) dh += 2 * Math.PI;
      const span = this.closed ? 2 * W * STEP : Math.max(1, (b - a) * STEP);
      this.ks[i] = dh / span;
    }
  }

  /** Wrap (closed) or clamp (open) a distance onto the path. */
  wrap(s: number): number {
    if (this.closed) return ((s % this.length) + this.length) % this.length;
    return Math.max(0, Math.min(this.length, s));
  }

  /** Index of the sample at or before s, and the fraction to the next one. */
  private locate(s: number): [number, number, number] {
    s = this.wrap(s);
    const ss = this.ss;
    let lo = 0;
    let hi = this.count - 1;
    if (s >= ss[hi]) {
      if (!this.closed) return [hi, hi, 0];
      const segLen = this.length - ss[hi];
      return [hi, 0, segLen > 0 ? (s - ss[hi]) / segLen : 0];
    }
    lo = this.before(s);
    hi = lo + 1;
    const f = (s - ss[lo]) / (ss[hi] - ss[lo] || 1);
    return [lo, hi, f];
  }

  /** The last sample at or before s, for an s on the path. The samples lie almost evenly, so it is next to where an even spacing would put it. */
  private before(s: number): number {
    const { ss } = this;
    const last = this.count - 1;
    if (s >= ss[last]) return last;
    let i = Math.floor((s / ss[last]) * last);
    if (!(i > 0)) i = 0;
    while (i > 0 && ss[i] > s) i--;
    while (i < last - 1 && ss[i + 1] <= s) i++;
    return i;
  }

  /** Index of the sample at or before s. */
  indexAt(s: number): number {
    return this.before(this.wrap(s));
  }

  /** Half the road's width (m) at s: how far the edges are from the centreline. */
  halfAt(s: number): number {
    return this.halves[this.before(this.wrap(s))];
  }

  sample(s: number, out: PathSample = { x: 0, z: 0, tx: 1, tz: 0, k: 0 }): PathSample {
    const [a, b, f] = this.locate(s);
    out.x = this.xs[a] + (this.xs[b] - this.xs[a]) * f;
    out.z = this.zs[a] + (this.zs[b] - this.zs[a]) * f;
    let tx = this.txs[a] + (this.txs[b] - this.txs[a]) * f;
    let tz = this.tzs[a] + (this.tzs[b] - this.tzs[a]) * f;
    const l = D.hypot(tx, tz) || 1;
    tx /= l;
    tz /= l;
    out.tx = tx;
    out.tz = tz;
    out.k = this.ks[a] + (this.ks[b] - this.ks[a]) * f;
    return out;
  }

  /** Point offset `lateral` metres to the right of the centreline at s. */
  pointAt(s: number, lateral = 0): [number, number] {
    const p = this.sample(s);
    return [p.x - p.tz * lateral, p.z + p.tx * lateral];
  }

  /**
   * Nearest point on the path. With `hintS` and `window`, only searches
   * that stretch (fast and avoids snapping to a neighbouring part of the lap).
   */
  project(x: number, z: number, hintS?: number, window = 30): PathProjection {
    let best = -1;
    let bestD = Infinity;
    const n = this.count;
    let from = 0;
    let to = n - 1;
    if (hintS !== undefined) {
      const a = this.indexAt(hintS);
      from = a - Math.ceil(window / STEP);
      to = a + Math.ceil(window / STEP);
    }
    for (let j = from; j <= to; j++) {
      const i = this.closed ? ((j % n) + n) % n : j;
      if (i < 0 || i >= n) continue;
      const d = D.sqr(this.xs[i] - x) + D.sqr(this.zs[i] - z);
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    }
    // Refine on the segment either side of the best sample.
    let bestS = this.ss[best];
    let bestLat = 0;
    let bestDist = Math.sqrt(bestD);
    for (const j of [best - 1, best]) {
      const i0 = this.closed ? ((j % n) + n) % n : j;
      const i1 = this.closed ? (i0 + 1) % n : i0 + 1;
      if (i0 < 0 || i1 >= n) continue;
      const ax = this.xs[i0];
      const az = this.zs[i0];
      const bx = this.xs[i1] - ax;
      const bz = this.zs[i1] - az;
      const L2 = bx * bx + bz * bz || 1;
      const t = Math.max(0, Math.min(1, ((x - ax) * bx + (z - az) * bz) / L2));
      const px = ax + bx * t;
      const pz = az + bz * t;
      const d = D.hypot(x - px, z - pz);
      if (d <= bestDist) {
        bestDist = d;
        const L = Math.sqrt(L2);
        const segS = i1 === 0 ? this.length - this.ss[i0] : this.ss[i1] - this.ss[i0];
        bestS = this.ss[i0] + segS * t;
        // Right of travel is (-tz, tx).
        bestLat = ((x - px) * (-bz / L) + (z - pz) * (bx / L));
      }
    }
    if (bestDist > 0 && bestLat === 0) {
      const p = this.sample(bestS);
      bestLat = (x - p.x) * -p.tz + (z - p.z) * p.tx;
    }
    return { s: this.wrap(bestS), lateral: bestLat, dist: bestDist };
  }
}
