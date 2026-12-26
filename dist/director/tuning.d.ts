/** What the director looks for and how it cuts. A game passes its own DirectorConfig, usually this one with its own moments added. */
import type { RaceEvent } from '../sim/types.ts';
import type { TimelineView } from '../timeline/reader.ts';
/**
 * A camera. `chase`, `rear` and `roof` ride with a car, `heli` flies beside the
 * race and `top` looks straight down on it. Anything else is a fixed one: `trackside` is whichever spot sees best, and the
 * others are spots of that kind only (`start`, `jump`, or a branch such as `pit`).
 */
export type CamMode = string;
export declare const MOVING_CAMS: readonly CamMode[];
/** May this camera use a spot of this kind? */
export declare const usesSpot: (cam: CamMode, spotKind: string) => boolean;
/** What is happening: one of the engine's kinds (see MOMENTS) or one of the game's own. */
export type MomentKind = string;
export interface KindTuning {
    /** Base score. */
    score: number;
    /** Seconds shown before and after the moment itself. */
    lead: number;
    tail: number;
    /** How well each camera tells this story (0..1). Cameras left out aren't used. */
    cams: Partial<Record<CamMode, number>>;
}
/** Moments every race can have. */
export declare const MOMENTS: Record<MomentKind, KindTuning>;
export declare const SHOTS: {
    /** Shortest and longest shot, and what to aim for when nothing decides it (s the viewer sees). */
    minShot: number;
    maxShot: number;
    calmShot: number;
    /** Places near the front count for more: x (1 + frontBonus / position). */
    frontBonus: number;
    /** The player's own drivers count for a little more. */
    focusBonus: number;
    /** A moment loses this share for each shot of the same kind, or with the same car, close by in time. */
    repeatKind: number;
    repeatCar: number;
    /** "Close by" (s). */
    repeatWindow: number;
    /** Below this a moment doesn't interrupt battles and calm shots. */
    worthCutting: number;
    /** Taken off a camera used in the last shot, and in the two before that. */
    sameCam: number;
    recentCam: number;
    /** Taken off a fixed spot seen in the last 25 s. */
    sameSpot: number;
    /** Share of a shot a fixed camera must be able to see its car. */
    mustSee: number;
};
/** Replays. The scores are the ones in MOMENTS after their bonuses. */
export declare const REPLAY: {
    /** Kinds that get an instant replay, from this score up. */
    instant: Record<MomentKind, number>;
    /** Kinds the "Replay" button goes back to, from this score up. */
    onRequest: Record<MomentKind, number>;
    /** Instant replays are at least this far apart in the race (s). */
    apart: number;
    /** No instant replay of something longer ago than this (s of race). */
    stale: number;
    /** Race seconds shown before and after the moment, and the longest clip. */
    before: number;
    after: number;
    longest: number;
    /** Playback speed at the key moment, and on the way there and back. */
    slow: number;
    approach: number;
    /** What the top moments reel may use, and how many clips it has (the win included). */
    top: MomentKind[];
    topCount: number;
};
/** What a moment is about, besides when and which car. */
export interface MomentDetails {
    rival?: number;
    /** Which of the two is in front before it happens. */
    ahead?: number;
    behind?: number;
    /** Multiplies the kind's score: how big a one this is. */
    factor?: number;
    /** The place it is about, if not the car's own. */
    position?: number;
    from?: number;
    to?: number;
}
export type AddMoment = (kind: MomentKind, t: number, car: number, details?: MomentDetails) => void;
/** Turns an event into the moments worth showing. */
export type EventReader = (e: RaceEvent, add: AddMoment, tl: TimelineView) => void;
export interface DirectorConfig {
    moments: Record<MomentKind, KindTuning>;
    shots: typeof SHOTS;
    replay: typeof REPLAY;
    /** Kinds that always happen at the same place: the next car there would be the same picture again. */
    samePlace: MomentKind[];
    /** Cameras of the game's own that ride with a car (an onboard; see RigOptions.mounts), so they need no fixed spot. */
    mounted?: CamMode[];
    /** Readers for the game's own event types, or to replace the engine's. */
    events: Record<string, EventReader>;
}
export declare const DIRECTOR: DirectorConfig;
