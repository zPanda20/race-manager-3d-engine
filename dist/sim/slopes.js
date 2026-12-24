import * as D from '../math/dmath.js';
export const G = 9.81;
/** Heights are taken this far either side of the centreline (m). */
const ACROSS = 3;
/** Climb and crests are measured over this many samples (about 1 m each) either way: long enough that a wrinkle in the height data isn't a crest. */
const SPAN = 12;
/** However light a car gets over a crest, it keeps this share of its weight. */
const MIN_LOAD = 0.2;
/** Measure a route. */
export function measureSlopes({ vehicle, surfaces }, track, pathId) {
    const path = track.paths[pathId];
    const { closed, count: n, xs, zs, txs, tzs, ss } = path;
    const wrap = (i) => (closed ? (i + n) % n : Math.max(0, Math.min(n - 1, i)));
    const height = (i, d) => track.heightOn(pathId, ss[i], xs[i] - tzs[i] * d, zs[i] + txs[i] * d);
    const h = new Float64Array(n);
    const bank = new Float64Array(n);
    for (let i = 0; i < n; i++) {
        const left = height(i, -ACROSS);
        const right = height(i, ACROSS);
        h[i] = (left + right) / 2;
        bank[i] = (left - right) / (2 * ACROSS);
    }
    /** Change per metre of route. */
    const rate = (values) => values.map((_, i) => {
        const a = wrap(i - SPAN);
        const b = wrap(i + SPAN);
        const run = ss[b] - ss[a];
        return (values[b] - values[a]) / (run > 0 ? run : run + path.length);
    });
    const gradient = rate(h);
    const dip = rate(gradient);
    const climb = gradient.map((g) => g / Math.sqrt(1 + g * g));
    // Flat out all the way: gravity takes speed off uphill and adds it downhill, and it settles back on the level.
    const flat = D.sqr(vehicle.maxSpeed);
    const top = new Float64Array(n);
    let v2 = flat;
    for (let j = 0; j < (closed ? 2 * n : n); j++) {
        const i = j % n;
        top[i] = Math.sqrt(v2);
        const accel = vehicle.accel * (surfaces[track.surfaceAt(pathId, ss[i])]?.accel ?? 1);
        v2 = Math.max(1, v2 + 2 * (accel * (1 - v2 / flat) - G * climb[i]) * (path.length / n));
    }
    return { climb, bank, dip, top };
}
/** Run one route's slopes on into a stretch of another's. */
export function joinSlopes(a, b, on) {
    if (!a || !b)
        return null;
    const join = (p, q) => Float64Array.from([...p, ...on.map((i) => q[i])]);
    return { climb: join(a.climb, b.climb), bank: join(a.bank, b.bank), dip: join(a.dip, b.dip), top: join(a.top, b.top) };
}
/** How hard the tyres are pressed on the road, as a multiple of the car's weight: downforce, dips and crests, at a speed (its square is given). */
export const tyreLoad = (vehicle, v2, slopes, i) => slopes ? Math.max(MIN_LOAD, 1 + vehicle.downforce * v2 + (slopes.dip[i] * v2) / G) : 1 + vehicle.downforce * v2;
/** Sideways pull (m/s²) the tyres must hold in a bend of curvature k: banking takes some of it, or adds to it. */
export const sidePull = (v2, k, slopes, i) => Math.abs(slopes ? v2 * k - G * slopes.bank[i] : v2 * k);
