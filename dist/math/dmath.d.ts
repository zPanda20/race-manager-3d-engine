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
export declare const PI = 3.141592653589793;
export declare function sin(x: number): number;
export declare function cos(x: number): number;
export declare function atan(x: number): number;
export declare function atan2(y: number, x: number): number;
export declare function exp(x: number): number;
export declare function hypot(x: number, y: number): number;
/** Integer and simple fractional powers only need *, / and sqrt. */
export declare function sqr(x: number): number;
