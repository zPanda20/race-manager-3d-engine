/**
 * Turns scored moments into a running order: which car, which camera, from when
 * to when, for the whole race.
 *
 *   1. Place the moments, best first, each around its own peak. A moment that no
 *      longer fits, or repeats what is shown nearby, drops out.
 *   2. Fill what is left with the best battle or a calm shot.
 *   3. Give every shot a camera, in order, so the same one doesn't come up twice running.
 */
import { sampleCar, standingsAt, type CarSample, type TimelineView } from '../timeline/reader.ts';
import type { Track } from '../track/track.ts';
import { spotScore, type CameraSpot } from './cameraSpots.ts';
import type { Moment } from './moments.ts';
import { MOVING_CAMS, usesSpot, type CamMode, type DirectorConfig } from './tuning.ts';

export interface Shot {
  from: number;
  to: number;
  moment: Moment;
  cam: CamMode;
  car: number;
  spot: CameraSpot | null;
  /** Why this camera, for the debug view. */
  camScore: number;
}

export interface PlanInput {
  tl: TimelineView;
  track: Track;
  spots: CameraSpot[];
  moments: Moment[];
  config: DirectorConfig;
  /** Playback speed: shots last longer in race time when it runs faster. */
  speed: number;
  /** Stay with this car, if the viewer picked one. */
  only?: number | null;
}

export interface Slot {
  from: number;
  to: number;
  moment: Moment;
}

const involves = (m: Moment, car: number) => m.car === car || m.rival === car;

export function planShots(input: PlanInput): Shot[] {
  const slots = placeMoments(input);
  fillGaps(input, slots);
  return chooseCameras(input, slots);
}

// --- 1. Moments ----------------------------------------------------------------------------

function placeMoments({ tl, moments, speed, only, config }: PlanInput): Slot[] {
  const D = config.shots;
  const min = D.minShot * speed;
  const slots: Slot[] = [];
  let left = moments.filter((m) => only == null || involves(m, only));
  while (left.length) {
    // Scores drop as similar shots are placed, so look again every time.
    let best: Moment | null = null;
    let bestScore = D.worthCutting;
    for (const m of left) {
      let score = m.score;
      for (const s of slots) {
        if (Math.abs(s.moment.t - m.t) > D.repeatWindow * speed) continue;
        // The next car over the same jump would be the same picture again.
        if (s.moment.kind === m.kind) score *= config.samePlace.includes(m.kind) && Math.abs(s.moment.t - m.t) < 10 * speed ? 0 : 1 - D.repeatKind;
        if (only == null && involves(s.moment, m.car)) score *= 1 - D.repeatCar;
      }
      if (score > bestScore) [best, bestScore] = [m, score];
    }
    if (!best) break;
    const m = best;
    left = left.filter((x) => x !== m);
    // The free time around its peak.
    if (slots.some((s) => s.from <= m.t && m.t <= s.to)) continue;
    const lo = Math.max(0, ...slots.filter((s) => s.to < m.t).map((s) => s.to));
    const hi = Math.min(tl.endTime, ...slots.filter((s) => s.from > m.t).map((s) => s.from));
    let from = Math.max(lo, m.from);
    let to = Math.min(hi, m.to);
    // Lengthen short ones: mostly before the moment, so the viewer sees it coming.
    const need = min - (to - from);
    if (need > 0) {
      from = Math.max(lo, from - need * 0.6);
      to = Math.min(hi, Math.max(to, from + min));
      from = Math.max(lo, Math.min(from, to - min));
    }
    if (to - from < min - 1e-6 || (m.kind !== 'start' && m.t - from < 0.4 * config.moments[m.kind].lead)) continue;
    // A gap too short for a shot of its own belongs to this one.
    if (from - lo < min) from = lo;
    if (hi - to < min) to = hi;
    slots.push({ from, to, moment: m });
    slots.sort((a, b) => a.from - b.from);
  }
  return slots;
}

// --- 2. Everything in between -----------------------------------------------------------------

function fillGaps({ tl, moments, speed, only, config }: PlanInput, slots: Slot[]) {
  const D = config.shots;
  const min = D.minShot * speed;
  const gaps: [number, number][] = [];
  let at = 0;
  for (const s of slots) {
    if (s.from - at > 1e-6) gaps.push([at, s.from]);
    at = Math.max(at, s.to);
  }
  if (tl.endTime - at > 1e-6) gaps.push([at, tl.endTime]);

  const battles = moments.filter((m) => m.kind === 'battle' && (only == null || involves(m, only)));
  const lastSeen = new Map<number, number>();
  for (const [from, to] of gaps) {
    if (to - from < min) {
      const next = slots.find((s) => s.from === to);
      const prev = slots.find((s) => s.to === from);
      if (prev) prev.to = to;
      else if (next) next.from = from;
      if (prev || next) continue;
    }
    const n = Math.max(1, Math.round((to - from) / (D.calmShot * speed)));
    for (let i = 0; i < n; i++) {
      const a = from + ((to - from) * i) / n;
      const b = from + ((to - from) * (i + 1)) / n;
      for (const s of slots) if (s.to <= a) for (const c of [s.moment.car, s.moment.rival]) if (c !== undefined) lastSeen.set(c, Math.max(lastSeen.get(c) ?? 0, s.to));
      const moment = calmSubject(tl, a, b, battles, lastSeen, D.repeatWindow * speed, config.moments.cruise.score, only);
      slots.push({ from: a, to: b, moment });
    }
    slots.sort((x, y) => x.from - y.from);
  }
}

/** The best battle in this stretch, or else a car worth a look: near the front, or not seen for a while. */
export function calmSubject(tl: TimelineView, a: number, b: number, battles: Moment[], lastSeen: Map<number, number>, window: number, cruiseScore: number, only?: number | null): Moment {
  const mid = (a + b) / 2;
  const cruise = (car: number): Moment => ({ kind: 'cruise', t: mid, from: a, to: b, car, ahead: car, behind: car, score: cruiseScore });
  if (only != null) return battles.find((m) => overlap(m, a, b) > 0.5) ?? cruise(only);
  const fresh = (car: number) => Math.min(1, (a - (lastSeen.get(car) ?? -Infinity)) / window);
  let best: Moment | null = null;
  let bestScore = 0;
  for (const m of battles) {
    const share = overlap(m, a, b);
    if (share < 0.6) continue;
    const score = m.score * share * (0.5 + 0.5 * fresh(m.car));
    if (score > bestScore) [best, bestScore] = [m, score];
  }
  if (best) return best;
  const st = standingsAt(tl, mid);
  const running = st.filter((s) => !s.retired && !s.finished);
  let car = (running[0] ?? st[0]).car;
  for (const s of running) {
    const score = (1 + 1.5 / s.position) * (0.4 + 0.6 * fresh(s.car));
    if (score > bestScore) [car, bestScore] = [s.car, score];
  }
  return cruise(car);
}

const overlap = (m: Moment, a: number, b: number) => Math.max(0, Math.min(m.to, b) - Math.max(m.from, a)) / (b - a);

// --- 3. Cameras ------------------------------------------------------------------------------------

export type Scene = Pick<PlanInput, 'tl' | 'track' | 'spots' | 'only' | 'config'>;

/** Another look at a moment: any camera but the one that had it live. */
export function replayShot(scene: Scene, slot: Slot, live: Shot | null, before: Shot[]): Shot {
  return pickCamera(scene, slot, before, live);
}

function chooseCameras(scene: Scene, slots: Slot[]): Shot[] {
  const out: Shot[] = [];
  for (const slot of slots) out.push(pickCamera(scene, slot, out));
  return out;
}

/** The best camera for a slot, given the shots `out` before it. */
export function pickCamera({ tl, track, spots, only, config }: Scene, slot: Slot, out: Shot[], not: Shot | null = null): Shot {
  const D = config.shots;
  const s = {} as CarSample;
  const m = slot.moment;
  let best: Shot | null = null;
  const consider = (cam: CamMode, car: number, spot: CameraSpot | null, score: number) => {
    if (not && not.cam === cam && not.spot === spot) return;
    out.slice(-3).forEach((p, i, last) => {
      // A cut to the same camera on another car looks like a glitch, not a cut.
      if (p.cam === cam && p.spot === spot) score -= i === last.length - 1 ? D.sameCam : D.recentCam;
      else if (p.cam === cam && !spot) score -= D.recentCam;
    });
    if (spot && out.some((p) => p.spot === spot && slot.from - p.to < 25)) score -= D.sameSpot;
    if (!best || score > best.camScore) best = { from: slot.from, to: slot.to, moment: m, cam, car, spot, camScore: score };
  };
  for (const [cam, liking] of Object.entries(config.moments[m.kind].cams) as [CamMode, number][]) {
    // Look back from the car in front, forward from the one behind.
    const car = only ?? (cam === 'rear' ? m.ahead : cam === 'chase' || cam === 'roof' ? m.behind : m.car);
    if (MOVING_CAMS.includes(cam) || config.mounted?.includes(cam)) {
      consider(cam, car, null, liking);
      continue;
    }
    for (const spot of spots) {
      if (!usesSpot(cam, spot.kind)) continue;
      const view = viewOf(tl, track, spot, car, slot, s, D.mustSee);
      if (view > 0) consider(cam, car, spot, liking * (0.55 + 0.45 * view));
    }
  }
  // Nothing on the list can see it: the helicopter always can.
  return best ?? { from: slot.from, to: slot.to, moment: m, cam: not?.cam === 'heli' ? 'chase' : 'heli', car: only ?? m.car, spot: null, camScore: 0 };
}

/** How well a spot covers a car through a shot: 0 if it loses it for too long, or at the key moment; else up to 1. */
function viewOf(tl: TimelineView, track: Track, spot: CameraSpot, car: number, slot: Slot, s: CarSample, mustSee: number): number {
  const N = 6;
  let sum = 0;
  let seen = 0;
  const key = Math.max(slot.from, Math.min(slot.to, slot.moment.t));
  if (spotScore(track, spot, sampleCar(tl, key, car, s)) === 0) return 0;
  for (let i = 0; i <= N; i++) {
    const v = spotScore(track, spot, sampleCar(tl, slot.from + ((slot.to - slot.from) * i) / N, car, s));
    if (v > 0) seen++;
    sum += v;
  }
  if (seen / (N + 1) < mustSee) return 0;
  // spotScore tops out around 2.8.
  return Math.min(1, sum / (N + 1) / 2.6);
}

