import { battlesAt, BATTLE_GAP } from './battles.js';
import { momentAdder, readEvent } from './moments.js';
import { calmSubject, pickCamera } from './shotPlan.js';
import { DIRECTOR } from './tuning.js';
/** How often it looks for something better (s). */
const THINK = 0.25;
export class LiveDirector {
    tl;
    track;
    spots;
    focusCars;
    config;
    /** The shot on air. */
    shot;
    shown = [];
    lastSeen = new Map();
    onAirFor = 0;
    sinceThought = Infinity;
    only = null;
    /** @param tl a TimelineBuffer with at least one frame in it */
    constructor(tl, track, spots, focusCars = [], config = DIRECTOR) {
        this.tl = tl;
        this.track = track;
        this.spots = spots;
        this.focusCars = focusCars;
        this.config = config;
        this.shot = this.cut(this.next(0), 0);
    }
    /**
     * The shot for playback time t; call it every frame.
     * @param dt real seconds since the last call
     * @param only stay with this car, if the viewer picked one
     */
    update(t, dt, only = null) {
        this.onAirFor += dt;
        this.sinceThought += dt;
        if (only !== this.only || t < this.shot.from) {
            // The viewer picked another car, or playback jumped.
            this.only = only;
            return this.cut(this.next(t), t);
        }
        if (this.onAirFor < this.config.shots.minShot || this.sinceThought < THINK)
            return this.shot;
        this.sinceThought = 0;
        const coming = this.coming(t);
        // Leave a moment alone until it is over, unless something much bigger is about to happen.
        const over = t >= this.shot.to;
        if (coming && coming !== this.shot.moment && coming.score > (over ? this.config.shots.worthCutting : this.shot.moment.score * 1.5))
            return this.cut(this.around(coming, t), t);
        if (over)
            return this.cut(this.next(t), t);
        return this.shot;
    }
    cut(slot, t) {
        const { tl, track, spots, only, config } = this;
        // Judge the cameras on the part of the shot that is known.
        const known = { ...slot, to: Math.min(slot.to, Math.max(t + 0.1, tl.endTime)) };
        this.shot = { ...pickCamera({ tl, track, spots, only, config }, known, this.shown), to: slot.to };
        this.shown.push(this.shot);
        if (this.shown.length > 12)
            this.shown.shift();
        for (const c of [this.shot.moment.car, this.shot.moment.rival])
            if (c !== undefined)
                this.lastSeen.set(c, slot.to);
        this.onAirFor = 0;
        this.sinceThought = 0;
        return this.shot;
    }
    /** The biggest moment in the buffer that hasn't gone by, with repeats marked down. */
    coming(t) {
        const { tl, config, only } = this;
        const found = [];
        const add = momentAdder(tl, this.focusCars, config, found);
        for (let i = tl.events.length - 1; i >= 0 && tl.events[i].t > t - 5; i--)
            if (tl.events[i].t > t - 0.3)
                readEvent(tl, tl.events[i], add, config);
        let best = null;
        for (const m of found) {
            if (only != null && m.car !== only && m.rival !== only)
                continue;
            for (const s of this.shown) {
                if (m.t - s.moment.t > config.shots.repeatWindow)
                    continue;
                if (s.moment.kind === m.kind && s.moment.t === m.t && s.moment.car === m.car)
                    m.score = 0;
                else if (s.moment.kind === m.kind)
                    m.score *= config.samePlace.includes(m.kind) && m.t - s.moment.t < 10 ? 0 : 1 - config.shots.repeatKind;
            }
            if (m.score > (best?.score ?? 0))
                best = m;
        }
        return best;
    }
    around(m, t) {
        return { from: t, to: Math.max(t + this.config.shots.minShot, m.t + this.config.moments[m.kind].tail), moment: m };
    }
    /** What to show from t when nothing special is going on. */
    next(t) {
        const { tl, config } = this;
        const { startTime } = tl;
        const found = [];
        const add = momentAdder(tl, this.focusCars, config, found);
        if (t < startTime + 1 && this.only == null) {
            // The grid, up to just after the lights.
            add('start', startTime, 0, { position: 1, from: 0 });
            if (found[0])
                return { from: t, to: startTime + config.moments.start.tail, moment: found[0] };
        }
        const to = t + config.shots.calmShot;
        for (const { cars, gap, position } of battlesAt(tl, t))
            add('battle', t, cars[0], { rival: cars[1], from: t, to, position, factor: 0.6 + 0.8 * (1 - gap / BATTLE_GAP) });
        // `to` is past the end of what is known; the fights are happening all the same.
        for (const m of found)
            m.to = to;
        const moment = calmSubject(tl, t, to, found, this.lastSeen, config.shots.repeatWindow, config.moments.cruise.score, this.only);
        return { from: t, to, moment: { ...moment, t } };
    }
}
