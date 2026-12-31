/**
 * Replays: instant ones after a big incident, and the top moments after the race.
 *
 * The race clock waits while a replay plays. Everything is on the timeline, so
 * nothing is missed and the race picks up exactly where it was.
 */
import type { TimelineView } from '../timeline/reader.ts';
import type { Track } from '../track/track.ts';
import type { CameraSpot } from './cameraSpots.ts';
import type { Moment } from './moments.ts';
import { type Shot } from './shotPlan.ts';
import { type DirectorConfig } from './tuning.ts';
/** A moment to show again, with everything that belongs to it. */
export interface Incident {
    moment: Moment;
    from: number;
    to: number;
}
export interface OnReplay {
    t: number;
    /** Race seconds that passed since the last frame. */
    passed: number;
    shot: Shot;
    /** True on the first frame of a clip: cut, and clear old particles. */
    cut: boolean;
}
export declare class Replays {
    private readonly tl;
    private readonly track;
    private readonly spots;
    private readonly config;
    /** Everything worth replaying on request, in race order. */
    readonly incidents: Incident[];
    /** The few that get an instant replay by themselves. */
    readonly instant: Incident[];
    readonly top: Incident[];
    private queue;
    private index;
    private t;
    private started;
    /** Incidents before this race time have had their chance. */
    private seenTo;
    constructor(tl: TimelineView, track: Track, spots: CameraSpot[], moments: Moment[], config?: DirectorConfig);
    get active(): boolean;
    /** Which clip of how many. */
    get clip(): {
        shot: Shot;
        index: number;
        count: number;
    } | null;
    /** The incident that is due an instant replay now that a live shot ended at time t, if any. */
    takeDue(t: number): Incident | null;
    /** Playback jumped to t: no replays of what came before. */
    jumped(t: number): void;
    /** The last incident that has happened by time t. */
    lastBefore(t: number): Incident | null;
    /** Play clips one after the other. `live` is how the race itself was shown, so replays use another angle. */
    play(incidents: Incident[], live: Shot[]): void;
    stop(): void;
    /** Move on by `dt` real seconds. Returns what to show, or null when the replay is over. */
    update(dt: number): OnReplay | null;
}
