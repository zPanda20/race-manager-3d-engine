/** Spline helpers shared by the track tools and the runtime. Plain maths, no three.js. */
import * as D from './dmath.ts';

/** Centripetal Catmull-Rom through points, sampled every `step` units. */
export function catmullRom(points: [number, number][], closed: boolean, step: number): [number, number][] {
  const n = points.length;
  const get = (i: number) => {
    if (closed) return points[((i % n) + n) % n];
    if (i < 0) return mirror(points[0], points[1]);
    if (i >= n) return mirror(points[n - 1], points[n - 2]);
    return points[i];
  };
  const segs = closed ? n : n - 1;
  const out: [number, number][] = [];
  for (let s = 0; s < segs; s++) {
    const p0 = get(s - 1);
    const p1 = get(s);
    const p2 = get(s + 1);
    const p3 = get(s + 2);
    const segLen = D.hypot(p2[0] - p1[0], p2[1] - p1[1]);
    const k = Math.max(1, Math.ceil(segLen / step));
    for (let j = 0; j < k; j++) out.push(crPoint(p0, p1, p2, p3, j / k));
  }
  if (!closed) out.push(points[n - 1]);
  return out;
}

function mirror(a: [number, number], b: [number, number]): [number, number] {
  return [2 * a[0] - b[0], 2 * a[1] - b[1]];
}

function crPoint(p0: number[], p1: number[], p2: number[], p3: number[], t: number): [number, number] {
  const alpha = 0.5;
  const tj = (ti: number, a: number[], b: number[]) => ti + powAlpha(D.hypot(b[0] - a[0], b[1] - a[1]) || 1e-6, alpha);
  const t0 = 0;
  const t1 = tj(t0, p0, p1);
  const t2 = tj(t1, p1, p2);
  const t3 = tj(t2, p2, p3);
  const tt = t1 + (t2 - t1) * t;
  const lerp = (a: number[], b: number[], ta: number, tb: number) => {
    const f = (tt - ta) / (tb - ta);
    return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f];
  };
  const a1 = lerp(p0, p1, t0, t1);
  const a2 = lerp(p1, p2, t1, t2);
  const a3 = lerp(p2, p3, t2, t3);
  const b1 = lerp(a1, a2, t0, t2);
  const b2 = lerp(a2, a3, t1, t3);
  const c = lerp(b1, b2, t1, t2);
  return [c[0], c[1]];
}

export function polylineLength(pts: [number, number][], closed: boolean): number {
  let L = 0;
  for (let i = 1; i < pts.length; i++) L += D.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
  if (closed) L += D.hypot(pts[0][0] - pts[pts.length - 1][0], pts[0][1] - pts[pts.length - 1][1]);
  return L;
}

/** d^alpha for the centripetal (0.5) and chordal (1) / uniform (0) cases, exactly; deterministic everywhere. */
function powAlpha(d: number, alpha: number): number {
  if (alpha === 0.5) return Math.sqrt(d);
  if (alpha === 1) return d;
  if (alpha === 0) return 1;
  if (alpha === 0.25) return Math.sqrt(Math.sqrt(d));
  throw new Error(`unsupported spline alpha ${alpha}`);
}
