/** Where the road is water or ice, so the cars throw up the right thing there. */
import type { Track } from '../track/track.ts';
import type { PathId, SurfaceType } from '../track/trackTypes.ts';

interface Sample {
  x: number;
  z: number;
  tx: number;
  tz: number;
  /** Half the road's width, and half the step to the next sample (m). */
  halfWidth: number;
  halfStep: number;
}

/** Stretches of road that can tell whether a point is on them. */
export class Stretches {
  private readonly samples: Sample[] = [];

  constructor(track: Track, runs: { path: PathId; from: number; to: number }[]) {
    for (const { path: id, from, to } of runs) {
      const path = track.paths[id];
      const halfStep = path.length / path.count / 2 + 0.1;
      for (let i = 0; i < path.count; i++) {
        if (path.ss[i] < from || path.ss[i] > to) continue;
        this.samples.push({ x: path.xs[i], z: path.zs[i], tx: path.txs[i], tz: path.tzs[i], halfWidth: path.width / 2, halfStep });
      }
    }
  }

  has(x: number, z: number): boolean {
    for (const p of this.samples) {
      const dx = x - p.x;
      const dz = z - p.z;
      if (Math.abs(dx * p.tx + dz * p.tz) <= p.halfStep && Math.abs(dx * p.tz - dz * p.tx) <= p.halfWidth) return true;
    }
    return false;
  }
}

/** The track's water crossings. */
export const fordsOf = (track: Track): Stretches => new Stretches(track, track.def.fords ?? []);

/** Everywhere a track has this surface (listed in `surfaces`). */
export function surfaceStretches(track: Track, type: SurfaceType): Stretches {
  return new Stretches(
    track,
    track.routes.flatMap((path) => (track.def.surfaces[path] ?? []).filter((r) => r.type === type).map((r) => ({ path, from: r.from, to: r.to }))),
  );
}
