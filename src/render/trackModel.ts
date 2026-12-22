/**
 * A plain model of any track: ground, roads, kerb lines, the start line and the
 * grid. Enough to watch a race on; a game builds its own scenery around it or
 * replaces it altogether.
 */
import * as THREE from 'three';
import { roadLift, type Track } from '../track/track.ts';
import type { PathId, SurfaceType } from '../track/trackTypes.ts';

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

export function buildTrackModel(track: Track, { ground = '#6f9a55', surfaces = {}, lines = '#f2f2ee', margin = 250 }: TrackModelOptions = {}): THREE.Group {
  const group = new THREE.Group();
  group.name = 'Track';
  const colours = { ...SURFACES, ...surfaces };
  group.add(buildGround(track, ground, margin));
  for (const id of track.routes) {
    const p = track.paths[id];
    const bySurface = new Map<SurfaceType, number[]>();
    const edge: number[] = [];
    const steps = Math.ceil(p.length / STEP);
    for (let i = 0; i < steps; i++) {
      const [a, b] = [(i * p.length) / steps, ((i + 1) * p.length) / steps];
      const type = track.surfaceAt(id, (a + b) / 2);
      if (!bySurface.has(type)) bySurface.set(type, []);
      ribbon(track, id, a, b, -p.width / 2, p.width / 2, 4, 0, bySurface.get(type)!);
      // Branches lie over the lap where they meet it, so only the lap gets lines there.
      if (id !== 'main' && onOther(track, id, (a + b) / 2)) continue;
      for (const side of [-1, 1]) {
        const d = side * (p.width / 2 - 0.35);
        ribbon(track, id, a, b, d - 0.15, d + 0.15, 1, 0.015, edge);
      }
    }
    for (const [type, positions] of bySurface) group.add(flat(positions, colours[type] ?? SURFACES.asphalt, `Road_${id}_${type}`));
    group.add(flat(edge, lines, `Lines_${id}`));
  }

  const marks: number[] = [];
  const { main } = track.paths;
  ribbon(track, 'main', 0, 0.8, -main.width / 2, main.width / 2, 6, 0.03, marks);
  const { path } = track.def.grid;
  const p = track.paths[path];
  for (const slot of track.gridSlots()) {
    const { s, lateral: d } = p.project(slot.x, slot.z);
    ribbon(track, path, s + 2.6, s + 2.8, d - 1.2, d + 1.2, 1, 0.03, marks);
  }
  group.add(flat(marks, lines, 'Marks'));
  return group;
}

/** Is this point of a branch or spur on the lap's own road? */
function onOther(track: Track, id: PathId, s: number): boolean {
  const [x, z] = track.paths[id].pointAt(s);
  return Math.abs(track.paths.main.project(x, z).dist) < (track.paths.main.width + track.paths[id].width) / 2;
}

/** Two triangles per cell between distances a and b and offsets d0 and d1, laid on the road. */
function ribbon(track: Track, id: PathId, a: number, b: number, d0: number, d1: number, across: number, up: number, out: number[]) {
  const p = track.paths[id];
  const at = (s: number, d: number) => {
    const [x, z] = p.pointAt(p.closed ? p.wrap(s) : s, d);
    return [x, track.heightOn(id, p.closed ? p.wrap(s) : s, x, z) + roadLift(id) + up, z];
  };
  for (let k = 0; k < across; k++) {
    const [l, r] = [d0 + ((d1 - d0) * k) / across, d0 + ((d1 - d0) * (k + 1)) / across];
    const [q0, q1, q2, q3] = [at(a, l), at(a, r), at(b, l), at(b, r)];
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
