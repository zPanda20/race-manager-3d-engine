/**
 * AI TV director for a recorded race (LiveDirector is for one that is still
 * running). The race is simulated before it plays, so the director plans
 * its shots for the whole race up front (moments.ts scores what happens,
 * shotPlan.ts turns that into shots) and then only looks up the current one.
 * That keeps it right after any jump in playback.
 */
import type { TimelineView } from '../timeline/reader.ts';
import type { Track } from '../track/track.ts';
import type { CameraSpot } from './cameraSpots.ts';
import { type Moment } from './moments.ts';
import { type Shot } from './shotPlan.ts';
import { type DirectorConfig } from './tuning.ts';
export declare class Director {
    private readonly tl;
    private readonly track;
    private readonly spots;
    private readonly config;
    readonly moments: Moment[];
    /** The shot on air. */
    shot: Shot;
    private readonly plans;
    private onAirFor;
    constructor(tl: TimelineView, track: Track, spots: CameraSpot[], focusCars?: number[], config?: DirectorConfig);
    /** The running order for a playback speed, for everyone or for one car. */
    plan(speed: number, only?: number | null): Shot[];
    /** Playback jumped: cut straight to whatever belongs there. */
    reset(): void;
    /** The shot for time t. `dt` is real time, so cuts keep their distance at any speed. */
    update(t: number, dt: number, speed: number, only?: number | null): Shot;
}
