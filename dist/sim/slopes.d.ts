/**
 * What the shape of the road does to a car: climbs and descents, banking, and
 * the dips and crests that press it down or make it light. Measured once per
 * route along its centreline. Only used by rules with `slopes: true`.
 */
import type { Track } from '../track/track.ts';
import type { PathId } from '../track/trackTypes.ts';
import type { SurfaceDef, VehicleDef } from './types.ts';
export declare const G = 9.81;
/** The road's shape per centreline sample. */
export interface Slopes {
    /** Share of gravity that holds the car back: the sine of the climb, negative downhill. */
    climb: Float64Array;
    /** Banking as height per metre across, + when the left side is higher (it helps right-handers). */
    bank: Float64Array;
    /** How the climb changes (1/m): + in a dip, - over a crest. */
    dip: Float64Array;
    /** The most a car flat out can do here (m/s): the vehicle's top speed on the level, less up a climb, more down a descent. */
    top: Float64Array;
}
/** Measure a route. */
export declare function measureSlopes({ vehicle, surfaces }: {
    vehicle: VehicleDef;
    surfaces: Record<string, SurfaceDef>;
}, track: Track, pathId: PathId): Slopes;
/** Run one route's slopes on into a stretch of another's. */
export declare function joinSlopes(a: Slopes | null, b: Slopes | null, on: number[]): Slopes | null;
/** How hard the tyres are pressed on the road, as a multiple of the car's weight: downforce, dips and crests, at a speed (its square is given). */
export declare const tyreLoad: (vehicle: VehicleDef, v2: number, slopes: Slopes | null, i: number) => number;
/** Sideways pull (m/s²) the tyres must hold in a bend of curvature k: banking takes some of it, or adds to it. */
export declare const sidePull: (v2: number, k: number, slopes: Slopes | null, i: number) => number;
