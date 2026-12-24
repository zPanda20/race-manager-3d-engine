/**
 * The playback clock: where we are in the timeline, how fast it runs and
 * whether it is paused. Everything on screen is a function of `t`.
 */
export class PlaybackClock {
    /** Playback time (s) in the timeline. */
    t = 0;
    speed = 1;
    paused = false;
    /** Length of the timeline (s). */
    end = Infinity;
    /** The viewer jumped to the result instead of watching up to it. */
    skipped = false;
    jumped = false;
    /** Move on by `dt` real seconds and return the race time that passed. */
    advance(dt, play = !this.paused) {
        const prev = this.t;
        if (play)
            this.t = Math.min(this.end, this.t + dt * this.speed);
        return this.t - prev;
    }
    /** Jump to a time. */
    seek(t) {
        this.t = Math.max(0, Math.min(this.end, t));
        this.skipped = false;
        this.jumped = true;
    }
    skipToEnd() {
        // Already there: the race was watched to the end.
        if (this.finished)
            return;
        this.seek(this.end);
        this.skipped = true;
    }
    get finished() {
        return this.t >= this.end;
    }
    /** True once after a jump, so stale particles and camera moves can be dropped. */
    takeJump() {
        const j = this.jumped;
        this.jumped = false;
        return j;
    }
}
