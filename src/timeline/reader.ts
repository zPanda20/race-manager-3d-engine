/**
 * Reading a race at any playback time: interpolated car states, standings and
 * gaps. Works on a finished RaceTimeline and on a TimelineBuffer that is still
 * growing. No three.js, so a server or a test can use it too.
 */
import { F, FLAG, type CarResult, type RaceEvent, type TimelineInfo } from '../sim/types.ts';

/** What the readers and the director need: a RaceTimeline, or a TimelineBuffer. */
export interface TimelineView extends Readonly<TimelineInfo> {
  readonly frameCount: number;
  readonly frames: Float32Array;
  readonly events: readonly RaceEvent[];
  /** Empty while a live race is running. */
  readonly results: readonly CarResult[];
  readonly endTime: number;
  readonly firstReach: ArrayLike<number>;
}

export interface CarSample {
  x: number;
  y: number;
  z: number;
  yaw: number;
  speed: number;
  steer: number;
  slide: number;
  progress: number;
  lap: number;
  flags: number;
  pitch: number;
  roll: number;
  smoke: number;
  /** Index into the timeline's `routes`. */
  route: number;
}

export interface Standing {
  car: number;
  position: number;
  lap: number;
  /** Seconds behind the leader on the road (null for the leader, and when it isn't known). */
  gap: number | null;
  onBranch: boolean;
  /** Has done what the rules ask on a branch (joker taken). */
  branchDone: boolean;
  finished: boolean;
  retired: boolean;
}

const lerpAngle = (a: number, b: number, t: number) => {
  let d = b - a;
  while (d > Math.PI) d -= 2 * Math.PI;
  while (d < -Math.PI) d += 2 * Math.PI;
  return a + d * t;
};

/** Where time t falls: the frames either side and how far between them. */
function locate(tl: TimelineView, t: number): [number, number, number] {
  const f = Math.max(0, Math.min(tl.frameCount - 1.0001, t / tl.frameDt));
  const i = Math.floor(f);
  return [i, Math.min(i + 1, Math.max(0, tl.frameCount - 1)), f - i];
}

export function sampleCar(tl: TimelineView, t: number, car: number, out: CarSample = blankSample()): CarSample {
  const [i0, i1, a] = locate(tl, t);
  const o0 = (i0 * tl.carCount + car) * tl.stride;
  const o1 = (i1 * tl.carCount + car) * tl.stride;
  const fr = tl.frames;
  const L = (k: number) => fr[o0 + k] + (fr[o1 + k] - fr[o0 + k]) * a;
  out.x = L(F.x);
  out.y = L(F.y);
  out.z = L(F.z);
  out.yaw = lerpAngle(fr[o0 + F.yaw], fr[o1 + F.yaw], a);
  out.speed = L(F.speed);
  out.steer = L(F.steer);
  out.slide = L(F.slide);
  out.progress = L(F.progress);
  out.lap = fr[(a < 0.5 ? o0 : o1) + F.lap];
  out.flags = fr[(a < 0.5 ? o0 : o1) + F.flags];
  out.pitch = L(F.pitch);
  out.roll = L(F.roll);
  out.smoke = L(F.smoke);
  out.route = fr[(a < 0.5 ? o0 : o1) + F.route];
  return out;
}

/** One of the rules' own values (see `channels`), from the nearest frame. */
export function sampleChannel(tl: TimelineView, t: number, car: number, channel: string): number {
  const k = tl.channels.indexOf(channel);
  if (k < 0) throw new Error(`this race has no channel "${channel}"`);
  const [i0, i1, a] = locate(tl, t);
  return tl.frames[((a < 0.5 ? i0 : i1) * tl.carCount + car) * tl.stride + tl.stride - tl.channels.length + k];
}

export function blankSample(): CarSample {
  return { x: 0, y: 0, z: 0, yaw: 0, speed: 0, steer: 0, slide: 0, progress: 0, lap: 0, flags: 0, pitch: 0, roll: 0, smoke: 0, route: 0 };
}

/** Time the first car reached a race distance (interpolated between split marks). Negative if that isn't known. */
export function firstReachAt(tl: TimelineView, progress: number): number {
  const f = progress / tl.splitStep;
  const i = Math.floor(f);
  if (i < 0) return 0;
  if (i + 1 >= tl.firstReach.length) return tl.firstReach.length ? tl.firstReach[tl.firstReach.length - 1] : -1;
  const a = tl.firstReach[i];
  const b = tl.firstReach[i + 1];
  if (a < 0 || b < 0) return a;
  return a + (b - a) * (f - i);
}

/** Race time of a car that has finished, penalties included. A lap down counts as a very long time. */
function totalOf(tl: TimelineView, car: number, t: number): number {
  const r = tl.results.find((x) => x.car === car);
  if (r) return (r.totalTime ?? 0) + r.lapsDown * 1e6;
  // Still live: from the events.
  let total = 0;
  for (const e of tl.events) {
    if (e.cars[0] !== car || e.t > t) continue;
    if (e.type === 'finish') total += e.t - tl.startTime;
    if (e.type === 'penalty' || e.type === 'jump-start') total += e.value ?? 0;
  }
  return total;
}

/**
 * Standings at playback time t. Finished cars are ordered by their total time;
 * everyone else by race distance. The gap is how long ago the first car was
 * where this car is now.
 */
export function standingsAt(tl: TimelineView, t: number): Standing[] {
  const s = blankSample();
  const rows = [] as (Standing & { key: number })[];
  const home = new Set<number>();
  for (const e of tl.events) if (e.type === 'finish' && e.t <= t) home.add(e.cars[0]);
  for (let c = 0; c < tl.carCount; c++) {
    sampleCar(tl, t, c, s);
    const finished = home.has(c);
    const retired = (s.flags & FLAG.retired) !== 0;
    // Finished cars by total time (penalties included), retired cars last.
    const key = finished ? 1e9 - totalOf(tl, c, t) : retired ? -1e6 + s.progress : s.progress;
    rows.push({
      car: c,
      position: 0,
      lap: s.lap,
      gap: null,
      onBranch: (s.flags & FLAG.onBranch) !== 0,
      branchDone: (s.flags & FLAG.branchDone) !== 0,
      finished,
      retired,
      key,
    });
  }
  rows.sort((a, b) => b.key - a.key || a.car - b.car);
  rows.forEach((r, i) => {
    r.position = i + 1;
    if (i === 0) return;
    if (r.finished) {
      const gap = totalOf(tl, r.car, t) - totalOf(tl, rows[0].car, t);
      r.gap = gap < 1e5 ? gap : null;
    } else if (r.retired) {
      r.gap = null;
    } else if (t > tl.startTime + 1) {
      const p = sampleCar(tl, t, r.car, s).progress;
      if (p >= 0) {
        const at = firstReachAt(tl, p);
        r.gap = at < 0 ? null : Math.max(0, t - at);
      } else {
        // Still on the start run (before the line, where no split times are
        // kept): the distance to the leader at the leader's speed.
        const lead = sampleCar(tl, t, rows[0].car, blankSample());
        r.gap = Math.max(0, (lead.progress - p) / Math.max(5, lead.speed));
      }
    }
  });
  return rows.map(({ key: _k, ...r }) => r);
}

/** The lap a broadcast shows: the leader's, capped at the race length. */
export function leaderLap(tl: TimelineView, t: number): number {
  let lap = 0;
  const s = blankSample();
  for (let c = 0; c < tl.carCount; c++) lap = Math.max(lap, sampleCar(tl, t, c, s).lap);
  return Math.min(tl.laps, Math.max(1, lap));
}
