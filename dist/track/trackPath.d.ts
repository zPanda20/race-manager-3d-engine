import type { TrackPathDef } from './trackTypes.ts';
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
export declare class TrackPath {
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
    constructor(def: TrackPathDef);
    /** Wrap (closed) or clamp (open) a distance onto the path. */
    wrap(s: number): number;
    /** Index of the sample at or before s, and the fraction to the next one. */
    private locate;
    /** The last sample at or before s, for an s on the path. The samples lie almost evenly, so it is next to where an even spacing would put it. */
    private before;
    /** Index of the sample at or before s. */
    indexAt(s: number): number;
    /** Half the road's width (m) at s: how far the edges are from the centreline. */
    halfAt(s: number): number;
    sample(s: number, out?: PathSample): PathSample;
    /** Point offset `lateral` metres to the right of the centreline at s. */
    pointAt(s: number, lateral?: number): [number, number];
    /**
     * Nearest point on the path. With `hintS` and `window`, only searches
     * that stretch (fast and avoids snapping to a neighbouring part of the lap).
     */
    project(x: number, z: number, hintS?: number, window?: number): PathProjection;
}
