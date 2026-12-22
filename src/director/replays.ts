/**
 * Replays: instant ones after a big incident, and the top moments after the race.
 *
 * The race clock waits while a replay plays. Everything is on the timeline, so
 * nothing is missed and the race picks up exactly where it was.
 */
import type { TimelineView } from '../timeline/reader.ts';
import type { Track } from '../track/track.ts';
import type { CameraSpot } from './cameraSpots.ts';
import type { Moment } from './moments.ts';
import { replayShot, type Shot } from './shotPlan.ts';
import { DIRECTOR, type DirectorConfig, type MomentKind } from './tuning.ts';

/** A moment to show again, with everything that belongs to it. */
export interface Incident {
  moment: Moment;
  from: number;
  to: number;
}

export interface OnReplay {
  t: number;
  /** Race seconds that passed since the last frame. */
  passed: number;
  shot: Shot;
  /** True on the first frame of a clip: cut, and clear old particles. */
  cut: boolean;
}

export class Replays {
  /** Everything worth replaying on request, in race order. */
  readonly incidents: Incident[];
  /** The few that get an instant replay by themselves. */
  readonly instant: Incident[];
  readonly top: Incident[];
  private queue: Shot[] = [];
  private index = 0;
  private t = 0;
  private started = false;
  /** Incidents before this race time have had their chance. */
  private seenTo = 0;

  constructor(
    private readonly tl: TimelineView,
    private readonly track: Track,
    private readonly spots: CameraSpot[],
    moments: Moment[],
    private readonly config: DirectorConfig = DIRECTOR,
  ) {
    const REPLAY = config.replay;
    this.incidents = group(tl, config, moments.filter((m) => m.score >= (REPLAY.onRequest[m.kind] ?? Infinity)));
    this.instant = [];
    for (const i of this.incidents) {
      if (i.moment.score < (REPLAY.instant[i.moment.kind] ?? Infinity)) continue;
      const last = this.instant[this.instant.length - 1];
      if (!last || i.moment.t - last.moment.t > REPLAY.apart) this.instant.push(i);
      // Too close together: keep the bigger one.
      else if (i.moment.score > last.moment.score) this.instant[this.instant.length - 1] = i;
    }
    this.top = topMoments(tl, config, moments);
  }

  get active(): boolean {
    return this.queue.length > 0;
  }

  /** Which clip of how many. */
  get clip(): { shot: Shot; index: number; count: number } | null {
    return this.active ? { shot: this.queue[this.index], index: this.index, count: this.queue.length } : null;
  }

  /** The incident that is due an instant replay now that a live shot ended at time t, if any. */
  takeDue(t: number): Incident | null {
    const due = this.instant.filter((i) => i.moment.t > this.seenTo && i.moment.t + 0.8 <= t).pop() ?? null;
    if (due) this.seenTo = due.moment.t;
    return due && t - due.moment.t < this.config.replay.stale ? due : null;
  }

  /** Playback jumped to t: no replays of what came before. */
  jumped(t: number) {
    this.stop();
    this.seenTo = t;
  }

  /** The last incident that has happened by time t. */
  lastBefore(t: number): Incident | null {
    return this.incidents.filter((i) => i.moment.t <= t).pop() ?? null;
  }

  /** Play clips one after the other. `live` is how the race itself was shown, so replays use another angle. */
  play(incidents: Incident[], live: Shot[]) {
    const shots: Shot[] = [];
    for (const i of incidents) {
      const shown = live.find((s) => s.from <= i.moment.t && i.moment.t < s.to) ?? null;
      shots.push(replayShot({ tl: this.tl, track: this.track, spots: this.spots, config: this.config }, i, shown, shots));
    }
    this.queue = shots;
    this.index = 0;
    this.started = false;
  }

  stop() {
    this.queue = [];
    this.index = 0;
    this.started = false;
  }

  /** Move on by `dt` real seconds. Returns what to show, or null when the replay is over. */
  update(dt: number): OnReplay | null {
    if (!this.active) return null;
    if (this.started && this.t >= this.queue[this.index].to) {
      // The last clip holds its final frame until the caller stops it.
      if (this.index + 1 >= this.queue.length) return null;
      this.index++;
      this.started = false;
    }
    const shot = this.queue[this.index];
    const cut = !this.started;
    if (cut) {
      this.started = true;
      this.t = shot.from;
      return { t: this.t, passed: 0, shot, cut };
    }
    const before = this.t;
    // Slowest around the key moment.
    const near = Math.abs(this.t - shot.moment.t) < 0.9;
    this.t = Math.min(shot.to, this.t + dt * (near ? this.config.replay.slow : this.config.replay.approach));
    return { t: this.t, passed: this.t - before, shot, cut };
  }
}

/** Contact, spin and puncture in one go are one incident: keep the biggest, and show it from the first to the last. */
function group(tl: TimelineView, { replay: REPLAY }: DirectorConfig, moments: Moment[]): Incident[] {
  const out: Incident[] = [];
  const cars = (m: Moment) => [m.car, m.rival];
  for (const m of [...moments].sort((a, b) => a.t - b.t)) {
    const from = Math.max(0, m.t - REPLAY.before);
    const to = Math.min(tl.endTime, m.t + REPLAY.after);
    const last = out[out.length - 1];
    if (last && m.t - last.moment.t < 2.5 && cars(m).some((c) => c !== undefined && cars(last.moment).includes(c))) {
      last.to = Math.min(to, last.from + REPLAY.longest);
      if (m.score > last.moment.score) last.moment = m;
      continue;
    }
    out.push({ moment: m, from, to });
  }
  return out;
}

/** The best few moments of the race in race order, always ending with the win. */
function topMoments(tl: TimelineView, config: DirectorConfig, moments: Moment[]): Incident[] {
  const REPLAY = config.replay;
  const picked: Incident[] = [];
  const count = new Map<MomentKind, number>();
  const win = moments.find((m) => m.kind === 'finish' || m.kind === 'photo-finish');
  let left = group(tl, config, moments.filter((m) => REPLAY.top.includes(m.kind) && (!win || m.t < win.t - 4)));
  while (left.length && picked.length < REPLAY.topCount - 1) {
    const worth = (i: Incident) => i.moment.score * 0.65 ** (count.get(i.moment.kind) ?? 0);
    const best = left.reduce((a, b) => (worth(b) > worth(a) ? b : a));
    count.set(best.moment.kind, (count.get(best.moment.kind) ?? 0) + 1);
    picked.push(best);
    left = left.filter((i) => Math.abs(i.moment.t - best.moment.t) > 6);
  }
  picked.sort((a, b) => a.moment.t - b.moment.t);
  if (win) picked.push({ moment: win, from: Math.max(0, win.t - 1.8), to: Math.min(tl.endTime, win.t + 0.9) });
  return picked;
}
