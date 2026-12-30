import { TrackPath } from './trackPath.ts';
import type { BankDef, BridgeDef, PathId, RidgeDef, SurfaceType, TrackDef } from './trackTypes.ts';
/** Height a ridge (jump) adds at (x, z). Smooth, with a crest sharp enough to fly off at speed. */
export declare function ridgeHeight(r: RidgeDef, x: number, z: number): number;
/** Height of a bridge's road at (x, z), or null off its ends. */
export declare function bridgeHeight(b: BridgeDef, x: number, z: number): number | null;
/** Where the lap runs over a bridge, and the stretch of it that passes underneath (m along the lap). */
export interface Crossing {
    over: [number, number];
    under: [number, number];
}
/** Height a banked corner adds at (x, z): zero on its centreline, up outside, down inside. */
export declare function bankHeight(b: BankDef, x: number, z: number): number;
/** Road surface height above the ground field, per route (keeps overlapping roads from flickering). */
export declare const roadLift: (path: PathId) => number;
export interface GridSlot {
    index: number;
    x: number;
    z: number;
    /** Unit heading (direction the car faces). */
    tx: number;
    tz: number;
}
export interface Junction {
    /** Distance along the main lap. */
    mainS: number;
}
/** A route that leaves the lap and joins it again: a joker, a pit lane. */
export interface Branch {
    id: PathId;
    path: TrackPath;
    out: Junction;
    in: Junction;
    /** Length of the lap between the split and the merge (what the branch replaces, m). */
    bypassed: number;
    /** For a branch beside the start line: the distance along it that is level with the line (m). */
    lineAt: number | null;
}
export declare class Track {
    readonly def: TrackDef;
    readonly paths: {
        main: TrackPath;
        [id: PathId]: TrackPath;
    };
    /** Every route: `main`, then the branches, then `start` if there is one. */
    readonly routes: PathId[];
    readonly branches: Branch[];
    /** Roads that are there but not raced on, by name. */
    readonly otherRoads: Record<string, TrackPath>;
    /** Where the start spur joins the lap (null when the grid is on the lap itself). */
    readonly startJoin: Junction | null;
    /** Levels the roads across, on tracks that give their heights. */
    private readonly roadProfile;
    /** Where the lap crosses over itself, on tracks with a bridge. */
    readonly crossing: Crossing | null;
    constructor(def: TrackDef);
    /** A branch by name. */
    branch(id: PathId): Branch | undefined;
    get lapLength(): number;
    /** Ground height (m) at a plan position. Smooth everywhere. */
    heightAt(x: number, z: number): number;
    /** Is this place on a route up on the bridge or its ramps? */
    onBridge(path: PathId, s: number): boolean;
    /** Road height (m) at (x, z) for something at distance s along a route: the bridge if that is where it is, else the ground. */
    heightOn(path: PathId, s: number, x: number, z: number): number;
    /** Which level of a crossing a place on a route is on: 1 on the bridge, -1 on the road underneath, 0 anywhere else. */
    levelOf(path: PathId, s: number): -1 | 0 | 1;
    /** Unit normal [x, y, z] of the ground, or of the bridge for something up on it at `on`. */
    normalAt(x: number, z: number, on?: {
        path: PathId;
        s: number;
    }): [number, number, number];
    surfaceAt(path: PathId, s: number): SurfaceType;
    /** Grid boxes, pole first. Rows of `perRow` back from the start line, staggered. */
    gridSlots(): GridSlot[];
    /** Plan-view bounds of every road, [minX, minZ, maxX, maxZ]. */
    bounds(): [number, number, number, number];
    /**
     * Distance from (x, z) to the nearest road edge (negative inside a road),
     * over every road. Brute force over samples; fine for building scenery.
     */
    roadDistance(x: number, z: number): number;
}
/** Throws with a clear message when a track file can't work. */
export declare function checkTrack(def: TrackDef): void;
