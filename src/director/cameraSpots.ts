/**
 * Fixed camera spots around a track. A track can place its own in
 * `cameras` (tracks/<id>.json); any kind it leaves out is generated from the
 * track's shape: the outside of the corners, the jump landings, the split and
 * merge of every branch, and the start line.
 */
import type { CarSample } from '../timeline/reader.ts';
import type { Track } from '../track/track.ts';
import type { CameraDef, PathId } from '../track/trackTypes.ts';
import { Sightlines, type CameraWorld } from './sightlines.ts';

/** 'corner', 'jump', 'start' or the id of a branch. */
export type SpotKind = string;

export interface CameraSpot {
  id: string;
  kind: SpotKind;
  x: number;
  y: number;
  z: number;
  /** Where it points when there is nothing to follow. */
  aimX: number;
  aimY: number;
  aimZ: number;
  /** The road it can see: per path, one flag per COVER_STEP metres. */
  cover: Record<PathId, Uint8Array>;
}

export const COVER_STEP = 5;
/** Furthest a fixed camera follows a car (m). */
export const REACH = 120;
/** Aim point above the road: the middle of a car. */
const CAR_MID = 0.8;
/** A car counts as seen when its doors are, not just its roof over a wall. */
const CAR_LOW = 0.35;

interface Corner {
  from: number;
  apex: number;
  to: number;
  /** +1 right, -1 left. */
  dir: number;
}

/** The main lap's proper corners: at least 30 degrees of turn. */
export function findCorners(track: Track): Corner[] {
  const p = track.paths.main;
  const out: Corner[] = [];
  let cur: (Corner & { turn: number; peak: number }) | null = null;
  const close = () => {
    if (cur && cur.turn > 0.52) out.push(cur);
    cur = null;
  };
  for (let i = 0; i < p.count; i++) {
    const k = p.ks[i];
    const s = p.ss[i];
    if (Math.abs(k) < 1 / 70) {
      if (cur && s - cur.to > 10) close();
      continue;
    }
    if (cur && cur.dir !== Math.sign(k)) close();
    cur ??= { from: s, apex: s, to: s, dir: Math.sign(k), turn: 0, peak: 0 };
    cur.turn += Math.abs(k) * (s - cur.to);
    cur.to = s;
    if (Math.abs(k) > cur.peak) {
      cur.peak = Math.abs(k);
      cur.apex = s;
    }
  }
  close();
  return out;
}

export function buildCameraSpots(track: Track, built: CameraWorld, warn: (message: string) => void = () => {}): CameraSpot[] {
  const sight = new Sightlines(track, built);
  const spots: CameraSpot[] = [];
  const { main, start } = track.paths;
  const PATHS = track.routes;
  const KINDS = ['corner', 'jump', 'start', ...track.branches.map((b) => b.id)];

  const make = (kind: SpotKind, d: Omit<CameraDef, 'kind'>): CameraSpot => {
    const path = track.paths[d.path];
    const [x, z] = path.pointAt(d.s, d.lateral);
    const [aimX, aimZ] = path.pointAt(d.aim ?? d.s, 0);
    const spot = { id: `${kind}-${spots.length + 1}`, kind, x, y: built.groundAt(x, z) + d.height, z, aimX, aimY: built.roadHeightAt(aimX, aimZ) + CAR_MID, aimZ } as CameraSpot;
    spot.cover = {} as CameraSpot['cover'];
    for (const id of PATHS) {
      const p = track.paths[id];
      const c = new Uint8Array(Math.ceil(p.length / COVER_STEP));
      for (let i = 0; i < c.length; i++) {
        const [px, pz] = p.pointAt(i * COVER_STEP);
        if (Math.hypot(px - x, pz - z) < REACH && sight.clear(x, spot.y, z, px, built.roadHeightAt(px, pz) + CAR_LOW, pz)) c[i] = 1;
      }
      spot.cover[id] = c;
    }
    return spot;
  };

  /** How much of a stretch a spot sees (0..1). */
  const sees = (spot: CameraSpot, id: PathId, from: number, to: number) => {
    let n = 0;
    let seen = 0;
    for (let s = from; s <= to; s += COVER_STEP, n++) if (covers(track, spot, id, s)) seen++;
    return n ? seen / n : 0;
  };

  /** Try every place in the list and keep the one with the best view. */
  const best = (kind: SpotKind, defs: Omit<CameraDef, 'kind'>[], score: (s: CameraSpot, d: Omit<CameraDef, 'kind'>) => number) => {
    let top: CameraSpot | null = null;
    let topScore = 0;
    for (const d of defs) {
      const [x, z] = track.paths[d.path].pointAt(d.s, d.lateral);
      // Not on another road, and not inside a wall or a stand.
      if (track.roadDistance(x, z) < 1.5 || sight.topAt(x, z) > built.groundAt(x, z) + d.height - 0.2) continue;
      const s = make(kind, d);
      const v = score(s, d);
      if (v > topScore) [top, topScore] = [s, v];
    }
    if (top) spots.push(top);
  };

  // --- The track's own cameras ---------------------------------------------------
  for (const c of (track.def.cameras ?? []) as Partial<CameraDef>[]) {
    if (!c || !KINDS.includes(c.kind!) || !PATHS.includes(c.path!) || ![c.s, c.lateral, c.height].every(Number.isFinite)) {
      warn(`track ${track.def.id}: camera ignored: ${JSON.stringify(c)}`);
      continue;
    }
    spots.push(make(c.kind!, c as CameraDef));
  }
  const missing = (k: SpotKind) => !spots.some((s) => s.kind === k);

  const grid = (ss: number[], lats: number[], heights: number[], aim: number, path: PathId = 'main') =>
    ss.flatMap((s) => lats.flatMap((lateral) => heights.map((height) => ({ path, s, lateral, height, aim }))));

  // --- Corners: outside, a little past the apex, so cars come at the camera ---------
  if (missing('corner')) {
    for (const c of findCorners(track)) {
      const outside = -c.dir;
      const hw = main.halfAt(c.apex);
      best(
        'corner',
        grid([c.apex - 15, c.apex, c.apex + 15, c.to + 10], [outside * (hw + 5), outside * (hw + 9), -outside * (hw + 5)], [2.6, 4.5], c.apex - 20),
        (s, d) => sees(s, 'main', c.from - 60, c.to + 45) + (Math.sign(d.lateral) === outside ? 0.15 : 0) + (d.height < 3 ? 0.05 : 0),
      );
    }
  }

  // --- Jumps: low on the verge past the landing, looking back at the crest --------------
  if (missing('jump')) {
    for (const j of track.def.jumps ?? []) {
      const p = track.paths[j.path];
      const lat = p.halfAt(j.s) + 2.2;
      best('jump', grid([j.s + 24, j.s + 30, j.s + 18, j.s + 38], [lat, -lat], [0.9, 1.5], j.s + 4, j.path), (s) => sees(s, j.path, j.s - 15, j.s + 60));
    }
  }

  // --- Branches: the split and the merge -----------------------------------------------------
  for (const { id, path, out: split, in: merge } of track.branches) {
    if (!missing(id)) continue;
    const out = split.mainS;
    const into = merge.mainS;
    const beside = (s: number) => [5, 9].flatMap((d) => [main.halfAt(s) + d, -main.halfAt(s) - d]);
    best(id, grid([out + 10, out + 25, out + 40, out - 5], beside(out), [3.2, 5], out), (s) => sees(s, 'main', out - 50, out + 30) + 1.5 * sees(s, id, 0, Math.min(80, path.length)));
    best(id, grid([into + 10, into + 25, into + 40, into - 5], beside(into), [3.2, 5], into), (s) => sees(s, 'main', into - 50, into + 50) + 1.5 * sees(s, id, Math.max(0, path.length - 80), path.length));
  }

  // --- Start: ahead of the front row, looking back down the grid ----------------------------
  if (missing('start')) {
    // The grid stands on the start spur, or on the lap just before the line.
    const id = track.def.grid.path;
    const road = track.paths[id];
    const front = road.length - track.def.grid.frontRowGap;
    const lat = road.halfAt(front) + 2.4;
    const slots = track.gridSlots();
    const ahead = [10, 14, 20, 28].map((d) => front + d);
    // It may be right at the end of the spur: carry on along the lap.
    const join = track.startJoin?.mainS ?? 0;
    const hw = main.halfAt(join);
    const defs = ahead.flatMap((s) => (s <= road.length ? grid([s], [lat, -lat, lat + 3, -lat - 3], [1.8, 3], front, id) : grid([join + s - road.length], [hw + 2.4, -hw - 2.4, hw + 5, -hw - 5], [1.8, 3], 0, 'main')));
    best('start', defs, (s) => slots.filter((g) => sight.clear(s.x, s.y, s.z, g.x, built.roadHeightAt(g.x, g.z) + CAR_LOW, g.z)).length + 0.1);
    const last = spots[spots.length - 1];
    if (last?.kind === 'start') {
      const [x, z] = road.pointAt(front - 6);
      Object.assign(last, { aimX: x, aimZ: z, aimY: built.roadHeightAt(x, z) + CAR_MID });
    }
  }

  // --- Fill any stretch no camera sees -----------------------------------------------------------
  for (const id of PATHS) {
    const p = track.paths[id];
    const end = p.closed ? p.length : p.length - 10;
    // Cars never drive the start spur behind the grid.
    for (let s = id === 'start' ? Math.max(0, start.length - track.def.grid.frontRowGap - 30) : 0; s < end; s += COVER_STEP) {
      if (spots.some((c) => covers(track, c, id, s))) continue;
      const h = p.halfAt(s);
      best('corner', grid([s - 15, s + 5, s + 15, s + 35, s + 55], [h + 5, -h - 5, h + 9, -h - 9, h + 14, -h - 14], [2.6, 4.5, 7], s + 10, id), (c) => (covers(track, c, id, s) ? sees(c, id, s - 10, s + 80) : 0));
    }
  }
  return spots;
}

export function covers(track: Track, spot: CameraSpot, path: PathId, s: number): boolean {
  const c = spot.cover[path];
  return c[Math.min(c.length - 1, Math.round(track.paths[path].wrap(s) / COVER_STEP) % c.length)] === 1;
}

export interface OnTrack {
  path: PathId;
  s: number;
}

/** Which road a car is on, and how far along it. */
export function whereIs(track: Track, c: CarSample): OnTrack {
  const path = track.routes[c.route] ?? 'main';
  return { path, s: track.paths[path].project(c.x, c.z).s };
}

/**
 * How good a view a spot has of a car now and over the next couple of seconds
 * (0 = can't see it). Cars coming at the camera beat cars driving away.
 */
export function spotScore(track: Track, spot: CameraSpot, car: CarSample, at = whereIs(track, car)): number {
  if (!covers(track, spot, at.path, at.s)) return 0;
  const d = Math.hypot(spot.x - car.x, spot.z - car.z);
  let ahead = 0;
  const p = track.paths[at.path];
  for (const dt of [0.6, 1.2, 1.8, 2.4]) {
    const s = at.s + car.speed * dt;
    if (!p.closed && s > p.length) ahead += 0.5;
    else if (covers(track, spot, at.path, s)) ahead += 1;
  }
  const coming = (Math.sin(car.yaw) * (spot.x - car.x) + Math.cos(car.yaw) * (spot.z - car.z)) / (d || 1);
  return 0.2 + ahead * 0.25 + coming * 0.6 + Math.max(0, 1 - Math.abs(d - 30) / 90);
}
