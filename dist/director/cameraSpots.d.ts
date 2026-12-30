/**
 * Fixed camera spots around a track. A track can place its own in
 * `cameras` (tracks/<id>.json); any kind it leaves out is generated from the
 * track's shape: the outside of the corners, the jump landings, the split and
 * merge of every branch, and the start line.
 */
import type { CarSample } from '../timeline/reader.ts';
import type { Track } from '../track/track.ts';
import type { PathId } from '../track/trackTypes.ts';
import { type CameraWorld } from './sightlines.ts';
/** 'corner', 'jump', 'start' or the id of a branch. */
export type SpotKind = string;
export interface CameraSpot {
    id: string;
    kind: SpotKind;
    x: number;
    y: number;
    z: number;
    /** Where it points when there is nothing to follow. */
    aimX: number;
    aimY: number;
    aimZ: number;
    /** The road it can see: per path, one flag per COVER_STEP metres. */
    cover: Record<PathId, Uint8Array>;
}
export declare const COVER_STEP = 5;
/** Furthest a fixed camera follows a car (m). */
export declare const REACH = 120;
interface Corner {
    from: number;
    apex: number;
    to: number;
    /** +1 right, -1 left. */
    dir: number;
}
/** The main lap's proper corners: at least 30 degrees of turn. */
export declare function findCorners(track: Track): Corner[];
export declare function buildCameraSpots(track: Track, built: CameraWorld, warn?: (message: string) => void): CameraSpot[];
export declare function covers(track: Track, spot: CameraSpot, path: PathId, s: number): boolean;
export interface OnTrack {
    path: PathId;
    s: number;
}
/** Which road a car is on, and how far along it. */
export declare function whereIs(track: Track, c: CarSample): OnTrack;
/**
 * How good a view a spot has of a car now and over the next couple of seconds
 * (0 = can't see it). Cars coming at the camera beat cars driving away.
 */
export declare function spotScore(track: Track, spot: CameraSpot, car: CarSample, at?: OnTrack): number;
export {};
