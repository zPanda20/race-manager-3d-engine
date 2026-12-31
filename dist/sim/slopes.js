import * as D from '../math/dmath.js';
export const G = 9.81;
/** Heights are taken this far either side of the centreline (m). */
const ACROSS = 3;
/** Climb and crests are measured over this many samples (about 1 m each) either way: long enough that a wrinkle in the height data isn't a crest. */
const SPAN = 12;
/** On progressive banking a car feels the tilt this far either side of itself (m): about its own width. */
const CAR = 1;
/** And the tilt is measured in places this far apart across the road (m), and runs evenly in between. */
const LANE_GAP = 1;
/** However light a car gets over a crest, it keeps this share of its weight. */
const MIN_LOAD = 0.2;
/** Banking `d` metres right of the centreline: height per metre across, + when the left side is higher. It changes smoothly from lane to lane. */
export function bankAt(slopes, i, d) {
    const { lanes } = slopes;
    if (!lanes)
        return slopes.bank[i];
    const last = lanes.count - 1;
    const at = Math.max(0, Math.min(last, d / LANE_GAP + last / 2));
    const a = Math.min(last - 1, Math.floor(at));
    const row = i * lanes.count + a;
    return lanes.bank[row] + (lanes.bank[row + 1] - lanes.bank[row]) * (at - a);
}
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
    let lanes = null;
    if (track.def.elevation.banks?.some((b) => b.across)) {
        const side = Math.ceil(path.halves.reduce((a, b) => Math.max(a, b)) / LANE_GAP);
        const count = 2 * side + 1;
        lanes = { count, bank: new Float64Array(n * count) };
        for (let i = 0; i < n; i++) {
            for (let j = 0; j < count; j++) {
                const d = (j - side) * LANE_GAP;
                lanes.bank[i * count + j] = (height(i, d - CAR) - height(i, d + CAR)) / (2 * CAR);
            }
        }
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
    return { climb, bank, lanes, dip, top };
}
/** The roads may differ in width: the narrower one's outer places repeat. */
function joinLanes(a, b, on) {
    if (!a || !b)
        return null;
    const count = Math.max(a.count, b.count);
    const rows = a.bank.length / a.count;
    const bank = new Float64Array((rows + on.length) * count);
    for (let row = 0; row < rows + on.length; row++) {
        const [from, i] = row < rows ? [a, row] : [b, on[row - rows]];
        const extra = (count - from.count) / 2;
        for (let j = 0; j < count; j++)
            bank[row * count + j] = from.bank[i * from.count + Math.max(0, Math.min(from.count - 1, j - extra))];
    }
    return { count, bank };
}
/** Run one route's slopes on into a stretch of another's. */
export function joinSlopes(a, b, on) {
    if (!a || !b)
        return null;
    const join = (p, q) => Float64Array.from([...p, ...on.map((i) => q[i])]);
    return { climb: join(a.climb, b.climb), bank: join(a.bank, b.bank), lanes: joinLanes(a.lanes, b.lanes, on), dip: join(a.dip, b.dip), top: join(a.top, b.top) };
}
/** How hard the tyres are pressed on the road, as a multiple of the car's weight: downforce, dips and crests, at a speed (its square is given). */
export const tyreLoad = (vehicle, v2, slopes, i) => slopes ? Math.max(MIN_LOAD, 1 + vehicle.downforce * v2 + (slopes.dip[i] * v2) / G) : 1 + vehicle.downforce * v2;
/** Sideways pull (m/s²) the tyres must hold in a bend of curvature k, `d` metres right of the centreline: banking takes some of it, or adds to it. */
export const sidePull = (v2, k, slopes, i, d) => Math.abs(slopes ? v2 * k - G * bankAt(slopes, i, d) : v2 * k);
