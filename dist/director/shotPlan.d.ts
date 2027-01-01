/**
 * Turns scored moments into a running order: which car, which camera, from when
 * to when, for the whole race.
 *
 *   1. Place the moments, best first, each around its own peak. A moment that no
 *      longer fits, or repeats what is shown nearby, drops out.
 *   2. Fill what is left with the best battle or a calm shot.
 *   3. Give every shot a camera, in order, so the same one doesn't come up twice running.
 */
import { type TimelineView } from '../timeline/reader.ts';
import type { Track } from '../track/track.ts';
import { type CameraSpot } from './cameraSpots.ts';
import type { Moment } from './moments.ts';
import { type CamMode, type DirectorConfig } from './tuning.ts';
export interface Shot {
    from: number;
    to: number;
    moment: Moment;
    cam: CamMode;
    car: number;
    spot: CameraSpot | null;
    /** Why this camera, for the debug view. */
    camScore: number;
}
export interface PlanInput {
    tl: TimelineView;
    track: Track;
    spots: CameraSpot[];
    moments: Moment[];
    config: DirectorConfig;
    /** Playback speed: shots last longer in race time when it runs faster. */
    speed: number;
    /** Stay with this car, if the viewer picked one. */
    only?: number | null;
}
export interface Slot {
    from: number;
    to: number;
    moment: Moment;
}
export declare function planShots(input: PlanInput): Shot[];
/** The best battle in this stretch, or else a car worth a look: near the front, or not seen for a while. */
export declare function calmSubject(tl: TimelineView, a: number, b: number, battles: Moment[], lastSeen: Map<number, number>, window: number, cruiseScore: number, only?: number | null): Moment;
export type Scene = Pick<PlanInput, 'tl' | 'track' | 'spots' | 'only' | 'config'>;
/** Another look at a moment: any camera but the one that had it live. */
export declare function replayShot(scene: Scene, slot: Slot, live: Shot | null, before: Shot[]): Shot;
/** The best camera for a slot, given the shots `out` before it. */
export declare function pickCamera({ tl, track, spots, only, config }: Scene, slot: Slot, out: Shot[], not?: Shot | null): Shot;
