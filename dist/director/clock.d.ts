/**
 * The playback clock: where we are in the timeline, how fast it runs and
 * whether it is paused. Everything on screen is a function of `t`.
 */
export declare class PlaybackClock {
    /** Playback time (s) in the timeline. */
    t: number;
    speed: number;
    paused: boolean;
    /** Length of the timeline (s). */
    end: number;
    /** The viewer jumped to the result instead of watching up to it. */
    skipped: boolean;
    private jumped;
    /** Move on by `dt` real seconds and return the race time that passed. */
    advance(dt: number, play?: boolean): number;
    /** Jump to a time. */
    seek(t: number): void;
    skipToEnd(): void;
    get finished(): boolean;
    /** True once after a jump, so stale particles and camera moves can be dropped. */
    takeJump(): boolean;
}
