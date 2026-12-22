/**
 * A timeline that grows while a live race runs: feed it frames and events as
 * they arrive, and read it with sampleCar(), standingsAt() and friends a second
 * or two behind the newest frame.
 */
import { F, type CarResult, type RaceEvent, type TimelineInfo } from '../sim/types.ts';
import type { TimelineView } from './reader.ts';

export class TimelineBuffer implements TimelineView {
  readonly trackId!: string;
  readonly rules!: string;
  readonly seed!: number;
  readonly laps!: number;
  readonly weather!: string;
  readonly carCount!: number;
  readonly frameDt: number;
  readonly frameTicks: number;
  readonly stride!: number;
  readonly channels!: string[];
  readonly routes!: string[];
  readonly startTime!: number;
  readonly splitStep!: number;

  frames: Float32Array;
  frameCount = 0;
  /** In order of `t`. */
  readonly events: RaceEvent[] = [];
  results: CarResult[] = [];
  readonly firstReach: number[] = [];
  /** The first time (s) there is a real frame for: later than 0 for someone who joined late. */
  from = 0;
  private done = -1;
  private readonly size: number;
  private readonly nextMark: number[] = [];

  /**
   * @param info from race.info(), sent as JSON
   * @param frameTicks ticks between the frames you will add, if the server sends fewer than it makes
   * @param past for someone joining late: the events and first-reach times so far (from race.timeline())
   */
  constructor(info: TimelineInfo, frameTicks = info.frameTicks, past?: { events: readonly RaceEvent[]; firstReach: ArrayLike<number> }) {
    Object.assign(this, info);
    this.frameTicks = frameTicks;
    this.frameDt = (info.frameDt / info.frameTicks) * frameTicks;
    this.size = info.carCount * info.stride;
    this.frames = new Float32Array(this.size * 256);
    if (past) {
      this.addEvents(past.events);
      this.firstReach.push(...Array.from(past.firstReach));
    }
  }

  /** The newest time there is a frame for (s); after finish(), the time the last car finished. */
  get endTime(): number {
    return this.done >= 0 ? this.done : this.newest;
  }

  /** The newest time there is a frame for (s). Play 1 to 2 s behind it. */
  get newest(): number {
    return Math.max(0, this.frameCount - 1) * this.frameDt;
  }

  /** Add the frame of a tick. Ticks must be multiples of `frameTicks`; missed ones are filled in, old ones ignored. */
  addFrame(tick: number, frame: ArrayLike<number>) {
    const at = tick / this.frameTicks;
    if (!Number.isInteger(at) || at < 0) throw new Error(`tick ${tick} is not a multiple of ${this.frameTicks}`);
    if (frame.length !== this.size) throw new Error(`a frame here has ${this.size} values, not ${frame.length}`);
    if (at < this.frameCount) return;
    if ((at + 1) * this.size > this.frames.length) {
      const bigger = new Float32Array(Math.max(this.frames.length * 2, (at + 256) * this.size));
      bigger.set(this.frames.subarray(0, this.frameCount * this.size));
      this.frames = bigger;
    }
    const { size, frames } = this;
    const last = this.frameCount - 1;
    if (last < 0) this.from = at * this.frameDt;
    for (let i = last + 1; i < at; i++) {
      // Nothing before: hold the first frame. Otherwise glide from the last one.
      const f = last < 0 ? 1 : (i - last) / (at - last);
      for (let k = 0; k < size; k++) {
        const a = last < 0 ? frame[k] : frames[last * size + k];
        const v = k % this.stride;
        let d = frame[k] - a;
        if (v === F.yaw) d = Math.atan2(Math.sin(d), Math.cos(d));
        // Counters, flags and the rules' values don't glide.
        const steps = v === F.lap || v === F.flags || v >= F.route;
        frames[i * size + k] = steps ? (f < 0.5 ? a : frame[k]) : a + d * f;
      }
    }
    frames.set(frame, at * size);
    this.frameCount = at + 1;
    this.reach(at * this.frameDt, frame);
  }

  addEvents(events: readonly RaceEvent[]) {
    for (const e of events) {
      // Some events arrive a little after the moment they belong to.
      let i = this.events.length;
      while (i > 0 && this.events[i - 1].t > e.t) i--;
      this.events.splice(i, 0, e);
    }
  }

  /** The race is over: the final results (raceResults) and the time the last car finished. */
  finish(results: CarResult[], endTime = this.newest) {
    this.results = results;
    this.done = endTime;
  }

  /** Note when marks along the race are first passed: gaps are measured with them. */
  private reach(t: number, frame: ArrayLike<number>) {
    for (let c = 0; c < this.carCount; c++) {
      const mark = Math.floor(frame[c * this.stride + F.progress] / this.splitStep);
      // A car seen for the first time may have been past this mark for a while.
      let next = this.nextMark[c] ?? (this.from === t && t > 0 ? mark + 1 : 0);
      for (; next <= mark; next++) {
        while (this.firstReach.length <= next) this.firstReach.push(-1);
        if (this.firstReach[next] < 0) this.firstReach[next] = t;
      }
      this.nextMark[c] = next;
    }
  }
}
