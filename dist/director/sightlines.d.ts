/**
 * What a camera can see: a height map of the ground and everything solid on it
 * (walls, stands, buildings), so camera spots can be checked for clear views
 * without raycasting the whole scene.
 */
import { type Track } from '../track/track.ts';
/** Triangles that stand in the way of a camera: walls, stands, buildings. In world coordinates. */
export interface Solid {
    /** x, y, z per corner. */
    positions: ArrayLike<number>;
    index?: ArrayLike<number> | null;
}
/** What a game tells the cameras about its world. trackWorld() is a bare track with nothing on it. */
export interface CameraWorld {
    /** Height of the ground, scenery hills included. */
    groundAt(x: number, z: number): number;
    /** Height of the road surface. */
    roadHeightAt(x: number, z: number): number;
    solids?: Solid[];
}
export declare function trackWorld(track: Track, solids?: Solid[]): CameraWorld;
export declare class Sightlines {
    private readonly built;
    private readonly x0;
    private readonly z0;
    private readonly nx;
    private readonly nz;
    private readonly h;
    constructor(track: Track, built: CameraWorld);
    /** Raise the cells under every standing triangle to the triangle's height. */
    private raster;
    private cell;
    /** Top of whatever stands at a point (ground, wall, stand...). */
    topAt(x: number, z: number): number;
    /** Is there a clear line between two points? The first and last few metres don't count. */
    clear(ax: number, ay: number, az: number, bx: number, by: number, bz: number): boolean;
}
