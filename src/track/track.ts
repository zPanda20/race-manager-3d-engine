/**
 * A loaded track: its routes, the height field, surfaces, junctions and grid.
 * No three.js here, so the race simulation can use it as is.
 */
import { RoadProfile } from './roadProfile.ts';
import { TrackPath } from './trackPath.ts';
import type { BankDef, BridgeDef, PathId, RidgeDef, SurfaceType, TrackDef, TrackPathDef } from './trackTypes.ts';
import * as D from '../math/dmath.ts';

const smoothstep = (t: number) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));

/** Height a ridge (jump) adds at (x, z). Smooth, with a crest sharp enough to fly off at speed. */
export function ridgeHeight(r: RidgeDef, x: number, z: number): number {
  const dx = x - r.x;
  const dz = z - r.z;
  const u = dx * r.dirX + dz * r.dirZ;
  if (u < -r.up || u > r.down) return 0;
  const w = Math.abs(dx * -r.dirZ + dz * r.dirX);
  const across = 1 - smoothstep((w - r.halfWidth) / r.edge);
  if (across <= 0) return 0;
  const along = u <= 0 ? smoothstep(1 + u / r.up) : 1 - smoothstep(u / r.down);
  return r.h * along * across;
}

/** Height of a bridge's road at (x, z), or null off its ends. */
export function bridgeHeight(b: BridgeDef, x: number, z: number): number | null {
  const u = (x - b.x) * b.dirX + (z - b.z) * b.dirZ;
  const half = b.flat / 2;
  if (u < -half - b.up || u > half + b.down) return null;
  const k = u < -half ? smoothstep(1 + (u + half) / b.up) : u > half ? 1 - smoothstep((u - half) / b.down) : 1;
  return b.base + (b.top - b.base) * k;
}

/** Where the lap runs over a bridge, and the stretch of it that passes underneath (m along the lap). */
export interface Crossing {
  over: [number, number];
  under: [number, number];
}

/** How far either side of the bridge the road underneath counts as the lower level (m). */
const UNDER_REACH = 60;

function findCrossing(b: BridgeDef, main: TrackPath): Crossing {
  let over: [number, number] | null = null;
  let mid = -1;
  let best = Infinity;
  for (let i = 0; i < main.count; i++) {
    const dx = main.xs[i] - b.x;
    const dz = main.zs[i] - b.z;
    const along = main.txs[i] * b.dirX + main.tzs[i] * b.dirZ;
    const across = Math.abs(dx * -b.dirZ + dz * b.dirX);
    if (along > 0.95 && across < 2 && bridgeHeight(b, main.xs[i], main.zs[i]) !== null) over = over ? [over[0], main.ss[i]] : [main.ss[i], main.ss[i]];
    const d = D.hypot(dx, dz);
    if (Math.abs(along) < 0.7 && d < best) {
      best = d;
      mid = main.ss[i];
    }
  }
  if (!over || best > 3) throw new Error('the bridge is not where the lap crosses itself');
  return { over, under: [mid - UNDER_REACH, mid + UNDER_REACH] };
}

const TAU = 2 * Math.PI;

/** Height that progressive banking adds `d` metres outwards from the circle: its slopes added up on the way there. */
function acrossHeight(pairs: [number, number][], d: number): number {
  /** Added up from the first pair to `x`. */
  const upTo = (x: number) => {
    if (x <= pairs[0][0]) return pairs[0][1] * (x - pairs[0][0]);
    let h = 0;
    for (let i = 1; i < pairs.length; i++) {
      const [[from, slope], [to, next]] = [pairs[i - 1], pairs[i]];
      const run = Math.min(x, to) - from;
      h += run * (slope + ((next - slope) * run) / (2 * (to - from)));
      if (x <= to) return h;
    }
    const [end, slope] = pairs[pairs.length - 1];
    return h + slope * (x - end);
  };
  return upTo(d) - upTo(0);
}

/** Height a banked corner adds at (x, z): zero on its centreline, up outside, down inside. */
export function bankHeight(b: BankDef, x: number, z: number): number {
  const dx = x - b.x;
  const dz = z - b.z;
  const d = D.hypot(dx, dz) - b.r;
  const ad = Math.abs(d);
  if (ad >= b.halfWidth + b.edge) return 0;
  const across = 1 - smoothstep((ad - b.halfWidth) / b.edge);
  const span = (((b.a1 - b.a0) % TAU) + TAU) % TAU;
  const u = (((D.atan2(dz, dx) - b.a0) % TAU) + TAU) % TAU;
  if (u > span) return 0;
  const along = smoothstep(u / b.fade) * smoothstep((span - u) / b.fade);
  return (b.slope * d + (b.across ? acrossHeight(b.across, d) : 0)) * across * along;
}

/** Road surface height above the ground field, per route (keeps overlapping roads from flickering). */
export const roadLift = (path: PathId): number => (path === 'main' ? 0.16 : 0.13);

export interface GridSlot {
  index: number;
  x: number;
  z: number;
  /** Unit heading (direction the car faces). */
  tx: number;
  tz: number;
}

export interface Junction {
  /** Distance along the main lap. */
  mainS: number;
}

/** A route that leaves the lap and joins it again: a joker, a pit lane. */
export interface Branch {
  id: PathId;
  path: TrackPath;
  out: Junction;
  in: Junction;
  /** Length of the lap between the split and the merge (what the branch replaces, m). */
  bypassed: number;
  /** For a branch beside the start line: the distance along it that is level with the line (m). */
  lineAt: number | null;
}

export class Track {
  readonly def: TrackDef;
  readonly paths: { main: TrackPath; [id: PathId]: TrackPath };
  /** Every route: `main`, then the branches, then `start` if there is one. */
  readonly routes: PathId[];
  readonly branches: Branch[];
  /** Roads that are there but not raced on, by name. */
  readonly otherRoads: Record<string, TrackPath>;
  /** Where the start spur joins the lap (null when the grid is on the lap itself). */
  readonly startJoin: Junction | null;
  /** Levels the roads across, on tracks that give their heights. */
  private readonly roadProfile: RoadProfile | null;
  /** Where the lap crosses over itself, on tracks with a bridge. */
  readonly crossing: Crossing | null;

  constructor(def: TrackDef) {
    checkTrack(def);
    this.def = def;
    const ids = Object.keys(def.paths).filter((id) => def.paths[id]);
    this.routes = ['main', ...ids.filter((id) => id !== 'main' && id !== 'start'), ...ids.filter((id) => id === 'start')];
    this.paths = Object.fromEntries(this.routes.map((id) => [id, new TrackPath(def.paths[id]!)])) as Track['paths'];
    this.otherRoads = Object.fromEntries(Object.entries(def.roads ?? {}).map(([id, road]) => [id, new TrackPath(road)]));
    const { main, start } = this.paths;
    this.crossing = def.elevation.bridge ? findCrossing(def.elevation.bridge, main) : null;
    this.roadProfile = def.elevation.profiles ? new RoadProfile({ ...this.paths, ...this.otherRoads }, def.elevation.profiles, (path, s) => this.onBridge(path, s)) : null;
    const L = main.length;
    this.branches = this.routes
      .filter((id) => id !== 'main' && id !== 'start')
      .map((id) => {
        const path = this.paths[id];
        const out = { mainS: main.project(path.xs[0], path.zs[0]).s };
        const into = { mainS: main.project(path.xs[path.count - 1], path.zs[path.count - 1]).s };
        const bypassed = (((into.mainS - out.mainS) % L) + L) % L;
        const toLine = L - out.mainS;
        return { id, path, out, in: into, bypassed, lineAt: toLine < bypassed ? (toLine / bypassed) * path.length : null };
      });
    this.startJoin = start ? { mainS: main.project(start.xs[start.count - 1], start.zs[start.count - 1]).s } : null;
  }

  /** A branch by name. */
  branch(id: PathId): Branch | undefined {
    return this.branches.find((b) => b.id === id);
  }

  get lapLength(): number {
    return this.paths.main.length;
  }

  /** Ground height (m) at a plan position. Smooth everywhere. */
  heightAt(x: number, z: number): number {
    const e = this.def.elevation;
    let h = e.plane.h0 + e.plane.dhdx * x + e.plane.dhdz * z;
    for (const b of e.bumps) {
      const d2 = (D.sqr(x - b.x) + D.sqr(z - b.z)) / (b.r * b.r);
      if (d2 < 9) h += b.h * D.exp(-d2);
    }
    if (this.roadProfile) h = this.roadProfile.heightAt(x, z, h);
    if (e.ridges) for (const r of e.ridges) h += ridgeHeight(r, x, z);
    if (e.banks) for (const b of e.banks) h += bankHeight(b, x, z);
    return h;
  }

  /** Is this place on a route up on the bridge or its ramps? */
  onBridge(path: PathId, s: number): boolean {
    const c = this.crossing;
    return c !== null && path === 'main' && s >= c.over[0] && s <= c.over[1];
  }

  /** Road height (m) at (x, z) for something at distance s along a route: the bridge if that is where it is, else the ground. */
  heightOn(path: PathId, s: number, x: number, z: number): number {
    const deck = this.onBridge(path, s) ? bridgeHeight(this.def.elevation.bridge!, x, z) : null;
    return deck ?? this.heightAt(x, z);
  }

  /** Which level of a crossing a place on a route is on: 1 on the bridge, -1 on the road underneath, 0 anywhere else. */
  levelOf(path: PathId, s: number): -1 | 0 | 1 {
    const c = this.crossing;
    if (c === null || path !== 'main') return 0;
    if (s >= c.over[0] && s <= c.over[1]) return 1;
    return s >= c.under[0] && s <= c.under[1] ? -1 : 0;
  }

  /** Unit normal [x, y, z] of the ground, or of the bridge for something up on it at `on`. */
  normalAt(x: number, z: number, on?: { path: PathId; s: number }): [number, number, number] {
    const e = 0.5;
    const h = (px: number, pz: number) => (on ? this.heightOn(on.path, on.s, px, pz) : this.heightAt(px, pz));
    const dhdx = (h(x + e, z) - h(x - e, z)) / (2 * e);
    const dhdz = (h(x, z + e) - h(x, z - e)) / (2 * e);
    const l = Math.sqrt(dhdx * dhdx + 1 + dhdz * dhdz);
    return [-dhdx / l, 1 / l, -dhdz / l];
  }

  surfaceAt(path: PathId, s: number): SurfaceType {
    const runs = this.def.surfaces[path];
    if (!runs) return 'asphalt';
    for (const r of runs) if (s >= r.from && s <= r.to) return r.type;
    // Small gaps between runs belong to the run before.
    let last: SurfaceType = 'asphalt';
    for (const r of runs) if (r.from <= s) last = r.type;
    return last;
  }

  /** Grid boxes, pole first. Rows of `perRow` back from the start line, staggered. */
  gridSlots(): GridSlot[] {
    const g = this.def.grid;
    const path = this.paths[g.path];
    const slots: GridSlot[] = [];
    for (let i = 0; i < g.slots; i++) {
      const row = Math.floor(i / g.perRow);
      const col = i % g.perRow;
      const back = g.frontRowGap + row * g.rowSpacing + col * g.stagger;
      const s = path.length - back;
      const lateral = (g.poleSide === 'right' ? -1 : 1) * (col - (g.perRow - 1) / 2) * g.lateralSpacing;
      const p = path.sample(s);
      slots.push({ index: i, x: p.x - p.tz * lateral, z: p.z + p.tx * lateral, tx: p.tx, tz: p.tz });
    }
    return slots;
  }

  /** Plan-view bounds of every road, [minX, minZ, maxX, maxZ]. */
  bounds(): [number, number, number, number] {
    let minX = Infinity;
    let minZ = Infinity;
    let maxX = -Infinity;
    let maxZ = -Infinity;
    for (const p of [...Object.values(this.paths), ...Object.values(this.otherRoads)]) {
      for (let i = 0; i < p.count; i++) {
        minX = Math.min(minX, p.xs[i]);
        maxX = Math.max(maxX, p.xs[i]);
        minZ = Math.min(minZ, p.zs[i]);
        maxZ = Math.max(maxZ, p.zs[i]);
      }
    }
    return [minX, minZ, maxX, maxZ];
  }

  /**
   * Distance from (x, z) to the nearest road edge (negative inside a road),
   * over every road. Brute force over samples; fine for building scenery.
   */
  roadDistance(x: number, z: number): number {
    let best = Infinity;
    for (const p of [...Object.values(this.paths), ...Object.values(this.otherRoads)]) {
      for (let i = 0; i < p.count; i += 2) {
        const d = D.hypot(p.xs[i] - x, p.zs[i] - z) - p.halves[i];
        if (d < best) best = d;
      }
    }
    return best;
  }
}

/** Throws with a clear message when a track file can't work. */
export function checkTrack(def: TrackDef): void {
  const bad = (why: string) => {
    throw new Error(`track "${def.id}": ${why}`);
  };
  const checkWidths = (id: string, { width, widths = [] }: TrackPathDef) => {
    if (!(width > 0)) bad(`route "${id}" needs a width`);
    if (widths.some(([s, w], i) => !(w > 0) || !(s >= 0) || (i > 0 && s <= widths[i - 1][0]))) bad(`route "${id}": its widths must be above 0, in order along it`);
  };
  if (!def.paths?.main) return bad('it needs a route called "main"');
  if (!def.paths.main.closed) bad('"main" must be closed');
  for (const [id, p] of Object.entries(def.paths)) {
    if (!p) continue;
    if (p.points.length < 4) bad(`route "${id}" needs at least 4 points`);
    checkWidths(id, p);
    if (id !== 'main' && p.closed) bad(`route "${id}" must be open: only "main" is a loop`);
  }
  for (const [id, p] of Object.entries(def.roads ?? {})) {
    if (def.paths[id]) bad(`road "${id}" has the name of a route`);
    if (p.points.length < 4) bad(`road "${id}" needs at least 4 points`);
    checkWidths(id, p);
  }
  if (!def.elevation?.plane) bad('it needs elevation.plane (all zeros for a flat track)');
  for (const { across } of def.elevation.banks ?? []) {
    if (across && (across.length < 2 || across.some(([d], i) => i > 0 && !(d > across[i - 1][0])))) bad("a bank's `across` needs at least 2 pairs, from the inside out");
  }
  if (!def.grid || !def.paths[def.grid.path]) bad('grid.path must be one of its routes');
}
