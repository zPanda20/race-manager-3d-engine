/**
 * A plain model of any track: ground, roads, kerb lines, the start line and the
 * grid. Enough to watch a race on; a game builds its own scenery around it or
 * replaces it altogether.
 */
import * as THREE from 'three';
import { roadLift, type Track } from '../track/track.ts';
import type { TrackPath } from '../track/trackPath.ts';
import type { SurfaceType } from '../track/trackTypes.ts';

export interface TrackModelOptions {
  ground?: THREE.ColorRepresentation;
  /** Road colour per surface. */
  surfaces?: Record<SurfaceType, THREE.ColorRepresentation>;
  lines?: THREE.ColorRepresentation;
  /** Ground shown beyond the track (m). */
  margin?: number;
}

const SURFACES: Record<SurfaceType, string> = { asphalt: '#4a4d52', tarmac: '#4a4d52', gravel: '#b08a5a', dirt: '#a67c4e', ice: '#cfe3ea' };
const STEP = 2;
/** Roads that aren't raced on lie a little lower than those that are (roadLift). */
const OTHER_LIFT = 0.1;

export function buildTrackModel(track: Track, { ground = '#6f9a55', surfaces = {}, lines = '#f2f2ee', margin = 250 }: TrackModelOptions = {}): THREE.Group {
  const group = new THREE.Group();
  group.name = 'Track';
  const colours = { ...SURFACES, ...surfaces };
  group.add(buildGround(track, ground, margin));
  const roads = [...track.routes.map((id) => [id, track.paths[id]] as const), ...Object.entries(track.otherRoads)];
  for (const [id, p] of roads) {
    const bySurface = new Map<SurfaceType, number[]>();
    const edge: number[] = [];
    const steps = Math.ceil(p.length / STEP);
    for (let i = 0; i < steps; i++) {
      const [a, b] = [(i * p.length) / steps, ((i + 1) * p.length) / steps];
      const type = track.surfaceAt(id, (a + b) / 2);
      if (!bySurface.has(type)) bySurface.set(type, []);
      const lift = id in track.otherRoads ? OTHER_LIFT : roadLift(id);
      const [ha, hb] = [p.halfAt(a), p.halfAt(b % p.length)];
      ribbon(track, id, p, a, b, [-ha, ha], [-hb, hb], 4, lift, bySurface.get(type)!);
      // Branches lie over the lap where they meet it, so only the lap gets lines there.
      if (id !== 'main' && !(id in track.otherRoads) && onLap(track, p, (a + b) / 2)) continue;
      for (const side of [-1, 1]) {
        const [da, db] = [side * (ha - 0.35), side * (hb - 0.35)];
        // No lines across another road: the lap's where it turns off an oval, the oval's under the lap.
        if (crosses(track, id, ...p.pointAt((a + b) / 2, (da + db) / 2))) continue;
        ribbon(track, id, p, a, b, [da - 0.15, da + 0.15], [db - 0.15, db + 0.15], 1, lift + 0.015, edge);
      }
    }
    for (const [type, positions] of bySurface) group.add(flat(positions, colours[type] ?? SURFACES.asphalt, `Road_${id}_${type}`));
    group.add(flat(edge, lines, `Lines_${id}`));
  }

  const marks: number[] = [];
  const { main } = track.paths;
  const across: Span = [-main.halfAt(0), main.halfAt(0)];
  ribbon(track, 'main', main, 0, 0.8, across, across, 6, roadLift('main') + 0.03, marks);
  const { path } = track.def.grid;
  const p = track.paths[path];
  for (const slot of track.gridSlots()) {
    const { s, lateral: d } = p.project(slot.x, slot.z);
    ribbon(track, path, p, s + 2.6, s + 2.8, [d - 1.2, d + 1.2], [d - 1.2, d + 1.2], 1, roadLift(path) + 0.03, marks);
  }
  group.add(flat(marks, lines, 'Marks'));
  return group;
}

/** Is this point of a branch or spur on the lap's own road? */
function onLap(track: Track, road: TrackPath, s: number): boolean {
  const { main } = track.paths;
  const at = main.project(...road.pointAt(s));
  return at.dist < main.halfAt(at.s) + road.halfAt(s);
}

/** Does a line of this road at (x, z) run over the lap, or the lap's over a road that isn't raced on? Along a shared edge it doesn't. */
function crosses(track: Track, id: string, x: number, z: number): boolean {
  if (id !== 'main' && !(id in track.otherRoads)) return false;
  const over = id === 'main' ? Object.values(track.otherRoads) : [track.paths.main];
  // Where two edges run together, the lap's line is the one that shows.
  const inside = id === 'main' ? 0.8 : -0.5;
  return over.some((road) => {
    const at = road.project(x, z);
    return at.dist < road.halfAt(at.s) - inside;
  });
}

/** From one place across the road to another (m, right of the centreline). */
type Span = [number, number];

/** Two triangles per cell between distances a and b, laid on the road: across `from` at a, and `to` at b. */
function ribbon(track: Track, id: string, p: TrackPath, a: number, b: number, from: Span, to: Span, across: number, up: number, out: number[]) {
  const at = (s: number, d: number) => {
    const [x, z] = p.pointAt(p.closed ? p.wrap(s) : s, d);
    return [x, track.heightOn(id, p.closed ? p.wrap(s) : s, x, z) + up, z];
  };
  const place = ([d0, d1]: Span, k: number) => d0 + ((d1 - d0) * k) / across;
  for (let k = 0; k < across; k++) {
    const [q0, q1, q2, q3] = [at(a, place(from, k)), at(a, place(from, k + 1)), at(b, place(to, k)), at(b, place(to, k + 1))];
    out.push(...q0, ...q1, ...q2, ...q2, ...q1, ...q3);
  }
}

function flat(positions: number[], colour: THREE.ColorRepresentation, name: string): THREE.Mesh {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.computeVertexNormals();
  const mesh = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color: colour, roughness: 0.95, side: THREE.DoubleSide }));
  mesh.name = name;
  mesh.receiveShadow = true;
  return mesh;
}

function buildGround(track: Track, colour: THREE.ColorRepresentation, margin: number): THREE.Mesh {
  const [x0, z0, x1, z1] = track.bounds();
  const [w, d] = [x1 - x0 + 2 * margin, z1 - z0 + 2 * margin];
  const cell = Math.max(4, Math.sqrt((w * d) / 60000));
  const g = new THREE.PlaneGeometry(w, d, Math.ceil(w / cell), Math.ceil(d / cell)).rotateX(-Math.PI / 2).translate((x0 + x1) / 2, 0, (z0 + z1) / 2);
  const pos = g.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const [x, z] = [pos.getX(i), pos.getZ(i)];
    // Coarser than the road, so it stays a little below it near one.
    const dip = track.roadDistance(x, z) < cell * 1.5 ? 0.35 : 0.05;
    pos.setY(i, track.heightAt(x, z) - dip);
  }
  g.computeVertexNormals();
  const mesh = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color: colour, roughness: 1 }));
  mesh.name = 'Ground';
  mesh.receiveShadow = true;
  return mesh;
}
