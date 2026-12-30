import * as THREE from 'three';
import type { Track } from '../track/track.ts';
import type { PathId } from '../track/trackTypes.ts';
/**
 * Put a car on the track surface at plan position (x, z), facing (tx, tz),
 * pitched and rolled to the ground. The car's local +Z is its front and +X
 * its left, so the basis is (left, up, forward). `on` is where it is along a
 * route, which tells a car on a bridge from one on the road below.
 */
export declare function placeOnGround(obj: THREE.Object3D, track: Track, x: number, z: number, tx: number, tz: number, lift?: number, on?: {
    path: PathId;
    s: number;
}): void;
