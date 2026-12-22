/** Boils a race down to hashes that only match when every bit does. */
import { createHash } from 'node:crypto';
import { simulateRace, standingsAt, type RaceContext, type RaceSetup, type RaceTimeline } from '../src/index.ts';

export interface Digest {
  /** Every car's pose, speed and flags, 30 times a second. */
  frames: string;
  events: string;
  results: string;
  gaps: string;
  standings: string;
  eventCount: number;
  winner: string;
}

export interface Golden extends Digest {
  /** The TV director's running order. */
  director: string;
  track: string;
  setup: RaceSetup;
}

/** The values RallyX has per car in a frame. The engine's frames start with the same ones. */
const RALLYX_STRIDE = 13;

const sha = (data: Uint8Array | string) => createHash('sha256').update(data).digest('hex').slice(0, 32);
const floats = (a: Float32Array) => sha(new Uint8Array(a.buffer, a.byteOffset, a.byteLength));
const number = (v: number | null | undefined) => (v == null ? null : v);

interface AnyEvent {
  t: number;
  type: string;
  cars: number[];
  value?: number;
  note?: string;
}
const eventRows = (events: AnyEvent[]) => JSON.stringify(events.map((e) => [e.t, e.type, e.cars, number(e.value), e.note ?? null]));

const TIMES = [3, 12, 40, 75.3, 110, 150, 400];

/** A RallyX timeline. */
export function rallyxDigest(tl: any, reader: { standingsAt(tl: any, t: number): any[] }): Digest {
  return {
    frames: floats(tl.frames),
    events: sha(eventRows(tl.events)),
    results: sha(JSON.stringify(tl.results.map((r: any) => [r.car, r.position, r.finishTime, r.penalty, r.totalTime, r.lapTimes, r.bestLap, r.jokerLap, r.gridPosition, r.status, r.note ?? null]))),
    gaps: floats(tl.firstReach),
    standings: sha(JSON.stringify(TIMES.map((t) => reader.standingsAt(tl, t).map((s) => [s.car, s.position, s.lap, s.gap, s.onJoker, s.jokerDone, s.finished, s.retired])))),
    eventCount: tl.events.length,
    winner: `car ${tl.results[0].car} in ${tl.results[0].totalTime?.toFixed(3)} s`,
  };
}

/** The same race in the engine. */
export function engineDigest(ctx: RaceContext, setup: RaceSetup): Digest {
  return timelineDigest(simulateRace(ctx, setup));
}

export function timelineDigest(tl: RaceTimeline): Digest {
  const cars = tl.frames.length / tl.stride;
  const frames = new Float32Array(cars * RALLYX_STRIDE);
  for (let i = 0; i < cars; i++) frames.set(tl.frames.subarray(i * tl.stride, i * tl.stride + RALLYX_STRIDE), i * RALLYX_STRIDE);
  return {
    frames: floats(frames),
    events: sha(eventRows(tl.events)),
    results: sha(JSON.stringify(tl.results.map((r) => [r.car, r.position, r.finishTime, r.penalty, r.totalTime, r.lapTimes, r.bestLap, r.extra?.jokerLap, r.gridPosition, r.status, r.note ?? null]))),
    gaps: floats(tl.firstReach),
    standings: sha(JSON.stringify(TIMES.map((t) => standingsAt(tl, t).map((s) => [s.car, s.position, s.lap, s.gap, s.onBranch, s.branchDone, s.finished, s.retired])))),
    eventCount: tl.events.length,
    winner: `car ${tl.results[0].car} in ${tl.results[0].totalTime?.toFixed(3)} s`,
  };
}

/** What the director makes of a race: camera places, scored moments, shots at 1x, 2x and for one car, and the replays. */
export function directorDigest(spots: any[], director: any, replays: any): string {
  const shots = (list: any[]) => list.map((s) => [s.from, s.to, s.cam, s.car, s.spot?.id ?? null, s.moment.kind, s.moment.t]);
  const clips = (list: any[]) => list.map((i) => [i.from, i.to, i.moment.kind, i.moment.t, i.moment.car]);
  replays.play(replays.top, director.plan(1));
  const reel = [];
  for (let c = replays.update(1 / 30); c; c = replays.update(1 / 30)) if (c.cut) reel.push(...shots([c.shot]));
  return sha(
    JSON.stringify([
      spots.map((s) => [s.id, s.kind, s.x, s.y, s.z, s.aimX, s.aimY, s.aimZ]),
      director.moments.map((m: any) => [m.kind, m.t, m.from, m.to, m.car, m.rival ?? null, m.ahead, m.behind, m.score]),
      shots(director.plan(1)),
      shots(director.plan(2)),
      shots(director.plan(1, 3)),
      clips(replays.incidents),
      clips(replays.instant),
      clips(replays.top),
      reel,
    ]),
  );
}
