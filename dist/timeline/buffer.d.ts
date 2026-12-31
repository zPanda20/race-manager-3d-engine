/**
 * A timeline that grows while a live race runs: feed it frames and events as
 * they arrive, and read it with sampleCar(), standingsAt() and friends a second
 * or two behind the newest frame.
 */
import { type CarResult, type RaceEvent, type TimelineInfo } from '../sim/types.ts';
import type { TimelineView } from './reader.ts';
export declare class TimelineBuffer implements TimelineView {
    readonly trackId: string;
    readonly rules: string;
    readonly seed: number;
    readonly laps: number;
    readonly weather: string;
    readonly carCount: number;
    readonly frameDt: number;
    readonly frameTicks: number;
    readonly stride: number;
    readonly channels: string[];
    readonly routes: string[];
    readonly startTime: number;
    readonly splitStep: number;
    frames: Float32Array;
    frameCount: number;
    /** In order of `t`. */
    readonly events: RaceEvent[];
    results: CarResult[];
    readonly firstReach: number[];
    /** The first time (s) there is a real frame for: later than 0 for someone who joined late. */
    from: number;
    private done;
    private readonly size;
    private readonly nextMark;
    /**
     * @param info from race.info(), sent as JSON
     * @param frameTicks ticks between the frames you will add, if the server sends fewer than it makes
     * @param past for someone joining late: the events and first-reach times so far (from race.timeline())
     */
    constructor(info: TimelineInfo, frameTicks?: number, past?: {
        events: readonly RaceEvent[];
        firstReach: ArrayLike<number>;
    });
    /** The newest time there is a frame for (s); after finish(), the time the last car finished. */
    get endTime(): number;
    /** The newest time there is a frame for (s). Play 1 to 2 s behind it. */
    get newest(): number;
    /** Add the frame of a tick. Ticks must be multiples of `frameTicks`; missed ones are filled in, old ones ignored. */
    addFrame(tick: number, frame: ArrayLike<number>): void;
    addEvents(events: readonly RaceEvent[]): void;
    /** The race is over: the final results (raceResults) and the time the last car finished. */
    finish(results: CarResult[], endTime?: number): void;
    /** Note when marks along the race are first passed: gaps are measured with them. */
    private reach;
}
