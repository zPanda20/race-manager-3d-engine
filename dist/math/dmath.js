/**
 * Deterministic maths for the simulation.
 *
 * JavaScript engines may return different last bits for Math.sin, cos, exp,
 * atan2, log... (Chrome 156 and Node 24 already disagree), and a race is a
 * chaotic system: one bit early on becomes a different race a minute later.
 * So everything the sim and the track geometry compute goes through these
 * functions, built only from + - * / and sqrt, which IEEE 754 makes exact
 * everywhere. Rapier runs as WebAssembly, which is bit-exact already.
 *
 * Algorithms and constants are from fdlibm (Sun Microsystems, freely
 * redistributable), simplified for the argument ranges a race needs.
 * Accuracy is within a couple of ulps, far more than the sim needs.
 */
const PIO2_HI = 1.5707963267341256; // pi/2, first 33 bits
const PIO2_LO = 6.077100506506192e-11; // pi/2 - PIO2_HI
const INV_PIO2 = 0.6366197723675814;
export const PI = 3.141592653589793;
const PI_LO = 1.2246467991473532e-16;
function kSin(x) {
    const z = x * x;
    const v = z * x;
    const r = 8.33333333332248946124e-3 + z * (-1.98412698298579493134e-4 + z * (2.75573137070700676789e-6 + z * (-2.50507602534068634195e-8 + z * 1.58969099521155010221e-10)));
    return x + v * (-1.66666666666666324348e-1 + z * r);
}
function kCos(x) {
    const z = x * x;
    const r = z * (4.16666666666666019037e-2 + z * (-1.38888888888741095749e-3 + z * (2.48015872894767294178e-5 + z * (-2.75573143513906633035e-7 + z * (2.08757232129817482790e-9 + z * -1.13596475577881948265e-11)))));
    return 1 - (0.5 * z - z * r);
}
/** Reduce x to [-pi/4, pi/4]; returns the quadrant in `q`. Good for |x| up to about 1e6. */
let q = 0;
function reduce(x) {
    const n = Math.round(x * INV_PIO2);
    q = ((n % 4) + 4) % 4;
    return x - n * PIO2_HI - n * PIO2_LO;
}
export function sin(x) {
    const r = reduce(x);
    switch (q) {
        case 0:
            return kSin(r);
        case 1:
            return kCos(r);
        case 2:
            return -kSin(r);
        default:
            return -kCos(r);
    }
}
export function cos(x) {
    const r = reduce(x);
    switch (q) {
        case 0:
            return kCos(r);
        case 1:
            return -kSin(r);
        case 2:
            return -kCos(r);
        default:
            return kSin(r);
    }
}
const ATAN_HI = [4.63647609000806093515e-1, 7.85398163397448278999e-1, 9.82793723247329054082e-1, 1.5707963267948966];
const ATAN_LO = [2.26987774529616870924e-17, 3.06161699786838301793e-17, 1.39033110312309984516e-17, 6.12323399573676603587e-17];
export function atan(x) {
    if (x !== x)
        return x;
    const neg = x < 0;
    let ax = neg ? -x : x;
    if (ax > 1e17)
        return neg ? -1.5707963267948966 : 1.5707963267948966;
    let id;
    if (ax < 0.4375)
        id = -1;
    else if (ax < 0.6875) {
        id = 0;
        ax = (2 * ax - 1) / (2 + ax);
    }
    else if (ax < 1.1875) {
        id = 1;
        ax = (ax - 1) / (ax + 1);
    }
    else if (ax < 2.4375) {
        id = 2;
        ax = (ax - 1.5) / (1 + 1.5 * ax);
    }
    else {
        id = 3;
        ax = -1 / ax;
    }
    const z = ax * ax;
    const w = z * z;
    const s1 = z * (3.33333333333329318027e-1 + w * (1.42857142725034663711e-1 + w * (9.09088713343650656196e-2 + w * (6.66107313738753120669e-2 + w * (4.97687799461593236017e-2 + w * 1.62858201153657823623e-2)))));
    const s2 = w * (-1.99999999998764832476e-1 + w * (-1.11111104054623557880e-1 + w * (-7.69187620504482999495e-2 + w * (-5.83357013379057348645e-2 + w * -3.65315727442169155270e-2))));
    let r;
    if (id < 0)
        r = ax - ax * (s1 + s2);
    else
        r = ATAN_HI[id] - (ax * (s1 + s2) - ATAN_LO[id] - ax);
    return neg ? -r : r;
}
export function atan2(y, x) {
    if (x !== x || y !== y)
        return NaN;
    if (x === 0) {
        if (y === 0)
            return 0;
        return y > 0 ? 1.5707963267948966 : -1.5707963267948966;
    }
    const z = atan(Math.abs(y / x));
    if (x > 0)
        return y < 0 ? -z : z;
    const r = PI - (z - PI_LO);
    return y < 0 ? -r : r;
}
/** 2^k for integer k in [-1022, 1023], built from the exponent bits (exact). */
const scaleBuf = new DataView(new ArrayBuffer(8));
function pow2(k) {
    scaleBuf.setUint32(0, (k + 1023) << 20);
    scaleBuf.setUint32(4, 0);
    return scaleBuf.getFloat64(0);
}
export function exp(x) {
    if (x !== x)
        return x;
    if (x > 709)
        return Infinity;
    if (x < -708)
        return 0;
    const k = Math.round(x * 1.4426950408889634);
    const hi = x - k * 6.93147180369123816490e-1;
    const lo = k * 1.90821492927058770002e-10;
    const r = hi - lo;
    const t = r * r;
    const c = r - t * (1.66666666666666019037e-1 + t * (-2.77777777770155933842e-3 + t * (6.61375632143793436117e-5 + t * (-1.65339022054652515390e-6 + t * 4.13813679705723846039e-8))));
    const y = 1 - (lo - (r * c) / (2 - c) - hi);
    return y * pow2(k);
}
export function hypot(x, y) {
    return Math.sqrt(x * x + y * y);
}
/** Integer and simple fractional powers only need *, / and sqrt. */
export function sqr(x) {
    return x * x;
}
