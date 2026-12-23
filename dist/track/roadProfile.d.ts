/**
 * Roads that are flat from side to side. A track can give each route a height
 * profile (`elevation.profiles`), and the ground on and beside the road then
 * follows it instead of the plain hillside. No three.js: the sim uses it too.
 *
 * The height at a spot is an average of the road heights around it, each
 * weighted by its distance to a high power. On a road the nearest metres of it
 * decide, whichever side of the centreline you stand on; between two roads the
 * ground runs smoothly from one to the other; further off the hillside takes over.
 */
import type { PathId } from './trackTypes.ts';
import type { TrackPath } from './trackPath.ts';
export declare class RoadProfile {
    private readonly x0;
    private readonly z0;
    private readonly nx;
    private readonly nz;
    /** Per cell of REACH m: the road points in it, as x, z, height in turn. */
    private readonly cells;
    /** The hillside's weight against the roads'. */
    private readonly hill;
    constructor(paths: Record<PathId, TrackPath>, profiles: Partial<Record<PathId, number[]>>, skip?: (path: PathId, s: number) => boolean);
    /** The ground at (x, z), where the hillside alone would be at `base`. */
    heightAt(x: number, z: number, base: number): number;
}
