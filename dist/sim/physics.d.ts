import type { VehicleDef } from './types.ts';
/** Load the physics engine (WebAssembly) once. Await this before simulating. */
export declare function initPhysics(): Promise<void>;
export interface ContactStart {
    a: number;
    b: number;
}
export declare class PhysicsWorld {
    private readonly vehicle;
    private world;
    private queue;
    private bodies;
    private colliders;
    private carOfCollider;
    constructor(dt: number, vehicle: VehicleDef);
    /** Add a car at plan position (x, z), facing yaw (three.js style: atan2(fx, fz)). Returns its index. */
    addCar(x: number, z: number, yaw: number): number;
    private enabled;
    /**
     * Take part in the next step or not. The sim only steps Rapier when cars
     * are close together and integrates free-running cars itself; a car that
     * isn't close to anyone is switched off so its stale pose can't collide.
     */
    setEnabled(idx: number, on: boolean): void;
    private level;
    /**
     * Where the lap crosses over itself: 1 on the bridge, -1 on the road below, 0
     * anywhere else. Cars on the two levels don't touch.
     */
    setLevel(idx: number, level: -1 | 0 | 1): void;
    /** Set a car's pose and this step's velocity. */
    setState(idx: number, x: number, z: number, yaw: number, vx: number, vz: number, yawRate: number): void;
    pose(idx: number): {
        x: number;
        z: number;
        yaw: number;
        vx: number;
        vz: number;
        yawRate: number;
    };
    /** Advance one step; returns car pairs that started touching. */
    step(): ContactStart[];
    free(): void;
}
