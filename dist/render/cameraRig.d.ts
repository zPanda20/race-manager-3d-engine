/**
 * The broadcast cameras: where the camera is and what it looks at, each frame.
 *
 * Moving cameras (chase, rear, roof, helicopter) glide with their car. Fixed ones
 * (trackside, jump, joker, start) stand on a spot from cameraSpots.ts, pan and
 * zoom, and cut from spot to spot. The director says which one is on.
 */
import * as THREE from 'three';
import { type CameraSpot } from '../director/cameraSpots.ts';
import { type CamMode } from '../director/tuning.ts';
import { type CarSample, type TimelineView } from '../timeline/reader.ts';
import type { Track } from '../track/track.ts';
import type { Effects } from './effects.ts';
/** What the cameras need from a game's 3D scene. createStage() makes one. */
export interface RigStage {
    camera: THREE.PerspectiveCamera;
    /** Height of the ground, so no camera ends up under it. */
    groundAt(x: number, z: number): number;
    /** Point the sun's shadow box at an area (half-size in metres). */
    shadowAt?(focus: THREE.Vector3, halfSize: number): void;
    /** Height of the picture in device pixels: particles are sized with it. */
    heightPx(): number;
}
/** A camera fixed to the car. Car space: metres, +X the car's left, +Y up, +Z the front. */
export interface Mount {
    at: [number, number, number];
    /** The point it looks at. */
    look: [number, number, number];
    fov: number;
}
export interface RigOptions {
    /** Cameras fixed to the car, by name. `roof` looks forward over the roof. Add an `onboard` here (and to DirectorConfig.mounted) if a game wants one. */
    mounts?: Record<CamMode, Mount>;
    /** How far behind the car the chase camera sits, and how far ahead the rear one does (m). */
    chase?: number;
    rear?: number;
}
export declare class CameraRig {
    private readonly stage;
    private readonly track;
    readonly spots: CameraSpot[];
    private readonly effects;
    private readonly options;
    /** The fixed spot in use, if any. */
    spot: CameraSpot | null;
    /** The director chose the spot: don't switch to another. */
    private locked;
    private mode;
    private snapNext;
    private heading;
    /** Of the car being shown (m/s). */
    private speed;
    private shownFor;
    private heliCar;
    private heliSince;
    private readonly goal;
    private readonly lookGoal;
    private readonly look;
    private readonly fwd;
    private readonly target;
    private readonly lastTarget;
    private readonly tilt;
    private readonly s;
    private readonly o;
    private readonly mounts;
    /** @param effects whose particles to size to the picture, if there are any */
    constructor(stage: RigStage, track: Track, spots: CameraSpot[], effects?: Effects | null, options?: RigOptions);
    /** Rides with a car or flies above it, so it isn't on a fixed spot. */
    private moving;
    /** Does this track have such a camera? */
    has(mode: CamMode): boolean;
    setMode(mode: CamMode): void;
    /** Cut to a camera, on a given spot if it is a fixed one. */
    cutTo(mode: CamMode, spot: CameraSpot | null): void;
    /** Cut to the next position instead of moving there. */
    snap(): void;
    /**
     * @param car the car to show
     * @param free true when nobody picked that car, so the helicopter may prefer a fight
     */
    update(tl: TimelineView, t: number, car: number, dt: number, free?: boolean): void;
    /**
     * Glide to the goal (or cut there) and look. The camera trails a moving car by
     * speed / rate metres; past RALLY_SPEED the rates go up, so a faster car doesn't run out of the picture.
     */
    private move;
    private zoom;
    /** Chase: behind the car. Rear: ahead of it, looking back at whoever is behind. */
    private follow;
    /** Fixed to the car. */
    private mounted;
    /** The hottest battle, or the leaders when nobody is fighting. */
    private heliTarget;
    /** High and to the side, wide enough for every car near the one it follows. */
    private heli;
    /** Straight down on the car, a little ahead of it. */
    private top;
    /** The best of the spots this mode may use for a car, or null if none can see it. */
    bestSpot(car: CarSample, mode?: CamMode): {
        spot: CameraSpot;
        score: number;
    } | null;
    private fixed;
}
