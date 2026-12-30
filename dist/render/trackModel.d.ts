/**
 * A plain model of any track: ground, roads, kerb lines, the start line and the
 * grid. Enough to watch a race on; a game builds its own scenery around it or
 * replaces it altogether.
 */
import * as THREE from 'three';
import { type Track } from '../track/track.ts';
import type { SurfaceType } from '../track/trackTypes.ts';
export interface TrackModelOptions {
    ground?: THREE.ColorRepresentation;
    /** Road colour per surface. */
    surfaces?: Record<SurfaceType, THREE.ColorRepresentation>;
    lines?: THREE.ColorRepresentation;
    /** Ground shown beyond the track (m). */
    margin?: number;
}
export declare function buildTrackModel(track: Track, { ground, surfaces, lines, margin }?: TrackModelOptions): THREE.Group;
