/**
 * A plain circuit with the grid on the lap itself and a pit lane beside the
 * start line: what an open-wheel game needs that no rallycross track has.
 */
import { dmath, type TrackDef } from '../../src/index.ts';

/**
 * A rounded rectangle, clockwise seen from above (right-handers), starting in the middle of the top straight.
 * Worked out with dmath, so the points are the same in every browser. A real track is a JSON file.
 */
function loop(halfLength: number, halfWidth: number, r: number): [number, number][] {
  const pts: [number, number][] = [];
  const line = (x0: number, z0: number, x1: number, z1: number) => {
    const n = Math.round(dmath.hypot(x1 - x0, z1 - z0) / 8);
    for (let i = 0; i < n; i++) pts.push([x0 + ((x1 - x0) * i) / n, z0 + ((z1 - z0) * i) / n]);
  };
  const arc = (cx: number, cz: number, from: number) => {
    const n = Math.round((r * Math.PI) / 2 / 8);
    for (let i = 0; i < n; i++) {
      const a = from + ((Math.PI / 2) * i) / n;
      pts.push([cx + r * dmath.cos(a), cz + r * dmath.sin(a)]);
    }
  };
  const [L, W] = [halfLength, halfWidth];
  line(0, -W, L - r, -W);
  arc(L - r, -W + r, -Math.PI / 2);
  line(L, -W + r, L, W - r);
  arc(L - r, W - r, 0);
  line(L - r, W, -L + r, W);
  arc(-L + r, W - r, Math.PI / 2);
  line(-L, W - r, -L, -W + r);
  arc(-L + r, -W + r, Math.PI);
  line(-L + r, -W, 0, -W);
  return pts;
}

export const pitTrack: TrackDef = {
  id: 'test-pits',
  name: 'Test circuit',
  paths: {
    main: { closed: true, width: 13, points: loop(420, 160, 70) },
    pit: {
      closed: false,
      width: 9,
      // Leaves the top straight 200 m before the line and joins it 200 m after.
      points: [
        [-200, -160], [-185, -159], [-170, -156], [-155, -150], [-140, -144], [-125, -141], [-110, -140],
        [-80, -140], [-50, -140], [-20, -140], [10, -140], [40, -140], [70, -140], [100, -140],
        [115, -141], [130, -144], [145, -150], [160, -156], [175, -159], [190, -160],
      ],
      from: { path: 'main' },
      to: { path: 'main' },
    },
  },
  surfaces: {},
  elevation: { plane: { h0: 0, dhdx: 0, dhdz: 0 }, bumps: [] },
  grid: { path: 'main', frontRowGap: 6, rowSpacing: 9, perRow: 2, lateralSpacing: 5, stagger: 4, poleSide: 'right', slots: 12 },
  data: { pitBoxes: { from: 75, spacing: 11, side: 2.4 } },
};
