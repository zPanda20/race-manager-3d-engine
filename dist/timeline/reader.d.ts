/**
 * Reading a race at any playback time: interpolated car states, standings and
 * gaps. Works on a finished RaceTimeline and on a TimelineBuffer that is still
 * growing. No three.js, so a server or a test can use it too.
 */
import { type CarResult, type RaceEvent, type TimelineInfo } from '../sim/types.ts';
/** What the readers and the director need: a RaceTimeline, or a TimelineBuffer. */
export interface TimelineView extends Readonly<TimelineInfo> {
    readonly frameCount: number;
    readonly frames: Float32Array;
    readonly events: readonly RaceEvent[];
    /** Empty while a live race is running. */
    readonly results: readonly CarResult[];
    readonly endTime: number;
    readonly firstReach: ArrayLike<number>;
}
export interface CarSample {
    x: number;
    y: number;
    z: number;
    yaw: number;
    speed: number;
    steer: number;
    slide: number;
    progress: number;
    lap: number;
    flags: number;
    pitch: number;
    roll: number;
    smoke: number;
    /** Index into the timeline's `routes`. */
    route: number;
}
export interface Standing {
    car: number;
    position: number;
    lap: number;
    /** Seconds behind the leader on the road (null for the leader, and when it isn't known). */
    gap: number | null;
    onBranch: boolean;
    /** Has done what the rules ask on a branch (joker taken). */
    branchDone: boolean;
    finished: boolean;
    retired: boolean;
}
export declare function sampleCar(tl: TimelineView, t: number, car: number, out?: CarSample): CarSample;
/** One of the rules' own values (see `channels`), from the nearest frame. */
export declare function sampleChannel(tl: TimelineView, t: number, car: number, channel: string): number;
export declare function blankSample(): CarSample;
/** Time the first car reached a race distance (interpolated between split marks). Negative if that isn't known. */
export declare function firstReachAt(tl: TimelineView, progress: number): number;
/**
 * Standings at playback time t. Finished cars are ordered by their total time;
 * everyone else by race distance. The gap is how long ago the first car was
 * where this car is now.
 */
export declare function standingsAt(tl: TimelineView, t: number): Standing[];
/** The lap a broadcast shows: the leader's, capped at the race length. */
export declare function leaderLap(tl: TimelineView, t: number): number;
