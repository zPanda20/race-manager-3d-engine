/**
 * What a camera can see: a height map of the ground and everything solid on it
 * (walls, stands, buildings), so camera spots can be checked for clear views
 * without raycasting the whole scene.
 */
import { bridgeHeight, roadLift, type Track } from '../track/track.ts';

const CELL = 2;
const MARGIN = 60;
/** Anything that starts higher than this off the ground is overhead (a roof, a gantry beam): it hides nothing. */
const OVERHEAD = 4;

/** Triangles that stand in the way of a camera: walls, stands, buildings. In world coordinates. */
export interface Solid {
  /** x, y, z per corner. */
  positions: ArrayLike<number>;
  index?: ArrayLike<number> | null;
}

/** What a game tells the cameras about its world. trackWorld() is a bare track with nothing on it. */
export interface CameraWorld {
  /** Height of the ground, scenery hills included. */
  groundAt(x: number, z: number): number;
  /** Height of the road surface. */
  roadHeightAt(x: number, z: number): number;
  solids?: Solid[];
}

export function trackWorld(track: Track, solids: Solid[] = []): CameraWorld {
  const { bridge } = track.def.elevation;
  const { main } = track.paths;
  const deckHalf = bridge ? main.halfAt(main.project(bridge.x, bridge.z).s) : 0;
  return {
    groundAt: (x, z) => track.heightAt(x, z),
    roadHeightAt(x, z) {
      const onDeck = bridge && Math.abs((x - bridge.x) * -bridge.dirZ + (z - bridge.z) * bridge.dirX) <= deckHalf;
      return ((onDeck ? bridgeHeight(bridge, x, z) : null) ?? track.heightAt(x, z)) + roadLift('main');
    },
    solids,
  };
}

export class Sightlines {
  private readonly x0: number;
  private readonly z0: number;
  private readonly nx: number;
  private readonly nz: number;
  private readonly h: Float32Array;

  constructor(track: Track, private readonly built: CameraWorld) {
    const [bx0, bz0, bx1, bz1] = track.bounds();
    this.x0 = bx0 - MARGIN;
    this.z0 = bz0 - MARGIN;
    this.nx = Math.ceil((bx1 - bx0 + 2 * MARGIN) / CELL);
    this.nz = Math.ceil((bz1 - bz0 + 2 * MARGIN) / CELL);
    this.h = new Float32Array(this.nx * this.nz);
    for (let j = 0; j < this.nz; j++) {
      for (let i = 0; i < this.nx; i++) this.h[j * this.nx + i] = built.groundAt(this.x0 + (i + 0.5) * CELL, this.z0 + (j + 0.5) * CELL);
    }
    for (const solid of built.solids ?? []) this.raster(solid);
  }

  /** Raise the cells under every standing triangle to the triangle's height. */
  private raster({ positions: p, index }: Solid) {
    const n = index ? index.length : p.length / 3;
    const at = (k: number) => (index ? index[k] : k) * 3;
    for (let t = 0; t < n; t += 3) {
      const [a, b, c] = [at(t), at(t + 1), at(t + 2)];
      const [ax, ay, az] = [p[a], p[a + 1], p[a + 2]];
      const [ux, uy, uz] = [p[b] - ax, p[b + 1] - ay, p[b + 2] - az];
      const [vx, vy, vz] = [p[c] - ax, p[c + 1] - ay, p[c + 2] - az];
      if (ay + Math.min(0, uy, vy) > this.built.groundAt(ax, az) + OVERHEAD) continue;
      const m = Math.ceil(Math.max(Math.hypot(ux, uz), Math.hypot(vx, vz), Math.hypot(ux - vx, uz - vz)) / (CELL / 2)) || 1;
      for (let i = 0; i <= m; i++) {
        for (let j = 0; j <= m - i; j++) {
          const k = this.cell(ax + (ux * i + vx * j) / m, az + (uz * i + vz * j) / m);
          if (k >= 0) this.h[k] = Math.max(this.h[k], ay + (uy * i + vy * j) / m);
        }
      }
    }
  }

  private cell(x: number, z: number): number {
    const i = Math.floor((x - this.x0) / CELL);
    const j = Math.floor((z - this.z0) / CELL);
    return i < 0 || j < 0 || i >= this.nx || j >= this.nz ? -1 : j * this.nx + i;
  }

  /** Top of whatever stands at a point (ground, wall, stand...). */
  topAt(x: number, z: number): number {
    const k = this.cell(x, z);
    return k < 0 ? this.built.groundAt(x, z) : this.h[k];
  }

  /** Is there a clear line between two points? The first and last few metres don't count. */
  clear(ax: number, ay: number, az: number, bx: number, by: number, bz: number): boolean {
    const d = Math.hypot(bx - ax, bz - az);
    for (let s = 3; s < d - 3; s += CELL / 2) {
      const f = s / d;
      if (this.topAt(ax + (bx - ax) * f, az + (bz - az) * f) > ay + (by - ay) * f) return false;
    }
    return true;
  }
}
