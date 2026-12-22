/**
 * The director for a race that is still running. It can only look as far ahead
 * as the TimelineBuffer reaches (play 1 to 2 s behind the newest frame), so it
 * picks one shot at a time: it cuts to a moment just before it happens, and in
 * between shows the best fight or a car worth a look.
 */
import type { TimelineView } from '../timeline/reader.ts';
import type { Track } from '../track/track.ts';
import type { CameraSpot } from './cameraSpots.ts';
import { type Shot } from './shotPlan.ts';
import { type DirectorConfig } from './tuning.ts';
export declare class LiveDirector {
    private readonly tl;
    private readonly track;
    private readonly spots;
    private readonly focusCars;
    private readonly config;
    /** The shot on air. */
    shot: Shot;
    private readonly shown;
    private readonly lastSeen;
    private onAirFor;
    private sinceThought;
    private only;
    /** @param tl a TimelineBuffer with at least one frame in it */
    constructor(tl: TimelineView, track: Track, spots: CameraSpot[], focusCars?: number[], config?: DirectorConfig);
    /**
     * The shot for playback time t; call it every frame.
     * @param dt real seconds since the last call
     * @param only stay with this car, if the viewer picked one
     */
    update(t: number, dt: number, only?: number | null): Shot;
    private cut;
    /** The biggest moment in the buffer that hasn't gone by, with repeats marked down. */
    private coming;
    private around;
    /** What to show from t when nothing special is going on. */
    private next;
}
