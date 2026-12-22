/** Renderer, scene, sky and sun. A game with its own scene only needs to give the camera rig a RigStage. */
import * as THREE from 'three';
import type { Track } from '../track/track.ts';
import type { RigStage } from './cameraRig.ts';
export interface Stage extends RigStage {
    renderer: THREE.WebGLRenderer;
    scene: THREE.Scene;
    shadowAt(focus: THREE.Vector3, halfSize: number): void;
    /** Match the canvas size; call every frame. */
    resize(): void;
}
export interface StageOptions {
    sky?: THREE.ColorRepresentation;
    /** Colour of the light from below. */
    ground?: THREE.ColorRepresentation;
    sun?: THREE.ColorRepresentation;
    /** Which way the sun is. */
    sunFrom?: [number, number, number];
    /** Passed to the WebGLRenderer. */
    renderer?: THREE.WebGLRendererParameters;
}
export declare function createStage(canvas: HTMLCanvasElement, track: Track, options?: StageOptions): Stage;
/** Make every mesh under an object cast shadows. */
export declare function castShadows(o: THREE.Object3D): void;
