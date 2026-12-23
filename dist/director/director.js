import { findMoments } from './moments.js';
import { planShots } from './shotPlan.js';
import { DIRECTOR } from './tuning.js';
export class Director {
    tl;
    track;
    spots;
    config;
    moments;
    /** The shot on air. */
    shot;
    plans = new Map();
    onAirFor = Infinity;
    constructor(tl, track, spots, focusCars = [], config = DIRECTOR) {
        this.tl = tl;
        this.track = track;
        this.spots = spots;
        this.config = config;
        this.moments = findMoments(tl, focusCars, config);
        this.shot = this.plan(1)[0];
    }
    /** The running order for a playback speed, for everyone or for one car. */
    plan(speed, only = null) {
        const key = `${speed}|${only}`;
        let p = this.plans.get(key);
        if (!p) {
            p = planShots({ tl: this.tl, track: this.track, spots: this.spots, moments: this.moments, config: this.config, speed, only });
            this.plans.set(key, p);
        }
        return p;
    }
    /** Playback jumped: cut straight to whatever belongs there. */
    reset() {
        this.onAirFor = Infinity;
    }
    /** The shot for time t. `dt` is real time, so cuts keep their distance at any speed. */
    update(t, dt, speed, only = null) {
        this.onAirFor += dt;
        const plan = this.plan(speed, only);
        const next = plan.find((s) => t < s.to) ?? plan[plan.length - 1];
        if (next !== this.shot && (this.onAirFor >= this.config.shots.minShot - 0.05 || this.onAirFor === Infinity)) {
            this.shot = next;
            this.onAirFor = 0;
        }
        return this.shot;
    }
}
