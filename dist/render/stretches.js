/** Stretches of road that can tell whether a point is on them. */
export class Stretches {
    samples = [];
    constructor(track, runs) {
        for (const { path: id, from, to } of runs) {
            const path = track.paths[id];
            const halfStep = path.length / path.count / 2 + 0.1;
            for (let i = 0; i < path.count; i++) {
                if (path.ss[i] < from || path.ss[i] > to)
                    continue;
                this.samples.push({ x: path.xs[i], z: path.zs[i], tx: path.txs[i], tz: path.tzs[i], halfWidth: path.halves[i], halfStep });
            }
        }
    }
    has(x, z) {
        for (const p of this.samples) {
            const dx = x - p.x;
            const dz = z - p.z;
            if (Math.abs(dx * p.tx + dz * p.tz) <= p.halfStep && Math.abs(dx * p.tz - dz * p.tx) <= p.halfWidth)
                return true;
        }
        return false;
    }
}
/** The track's water crossings. */
export const fordsOf = (track) => new Stretches(track, track.def.fords ?? []);
/** Everywhere a track has this surface (listed in `surfaces`). */
export function surfaceStretches(track, type) {
    return new Stretches(track, track.routes.flatMap((path) => (track.def.surfaces[path] ?? []).filter((r) => r.type === type).map((r) => ({ path, from: r.from, to: r.to }))));
}
