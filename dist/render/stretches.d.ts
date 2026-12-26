/** Where the road is water or ice, so the cars throw up the right thing there. */
import type { Track } from '../track/track.ts';
import type { PathId, SurfaceType } from '../track/trackTypes.ts';
/** Stretches of road that can tell whether a point is on them. */
export declare class Stretches {
    private readonly samples;
    constructor(track: Track, runs: {
        path: PathId;
        from: number;
        to: number;
    }[]);
    has(x: number, z: number): boolean;
}
/** The track's water crossings. */
export declare const fordsOf: (track: Track) => Stretches;
/** Everywhere a track has this surface (listed in `surfaces`). */
export declare function surfaceStretches(track: Track, type: SurfaceType): Stretches;
