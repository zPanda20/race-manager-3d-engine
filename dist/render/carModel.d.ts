/**
 * Loading a car that follows the node-name convention:
 *
 *   Body, Wheel_FL, Wheel_FR, Wheel_RL, Wheel_RR (wheels roll on their local X)
 *   metres, +Y up, front faces +Z, origin on the ground under the car's centre
 *   plainly named materials; the ones listed in the spec take the livery
 *
 * The file is never changed: anything it needs is done here, once, at load time.
 */
import * as THREE from 'three';
import { type LiveryLayout } from './liveryLayout.ts';
import type { PlateSpot } from './numberPlates.ts';
export type WheelId = 'FL' | 'FR' | 'RL' | 'RR';
export interface CarSpec {
    /** Name of the node to use as the car. Default: whatever `Body` sits in. */
    root?: string;
    /**
     * Materials that take the livery, and which team colour shows where the
     * livery image is transparent: 1 or 2. RallyX: { Paint: 1, Paint2: 2, Stripe: 2 }.
     */
    livery: Record<string, 1 | 2>;
    /** The template its liveries are painted on. Default: RallyX's rally car. */
    layout?: LiveryLayout;
    /** Where the race numbers go. */
    plates: PlateSpot[];
    /** Materials that light up at night: colour and strength. */
    lamps?: Record<string, {
        color: THREE.ColorRepresentation;
        strength: number;
    }>;
    /** Where engine smoke comes out (car space). Default: over the front axle. */
    engine?: [number, number, number];
    /**
     * Changes to this model at load time, before it is cloned: hide a baked-in
     * number, fix a normal. May return plates measured on the model, which replace `plates`.
     */
    prepare?(root: THREE.Object3D): PlateSpot[] | void;
}
export interface CarTemplate {
    /** The car after its load-time changes. Don't add it to a scene; make a RaceCar from it. */
    root: THREE.Object3D;
    spec: CarSpec;
    layout: LiveryLayout;
    plates: PlateSpot[];
    /** The model's own materials that take the livery, by name. */
    liveryMaterials: Record<string, THREE.MeshStandardMaterial>;
}
/** Check a freshly loaded model and get it ready. Works in the browser and in Node; throws with everything that is missing. */
export declare function prepareCar(scene: THREE.Object3D, spec: CarSpec): CarTemplate;
/** Browser: fetch a .glb and get it ready. Do it once per model. */
export declare function loadCar(url: string, spec: CarSpec): Promise<CarTemplate>;
/** Light a car's lamps, or put them out. All cars from one template share them. */
export declare function setLamps(template: CarTemplate, on: boolean): void;
export interface CarInstance {
    root: THREE.Group;
    /** Groups around the front wheels. Rotate on Y to steer. */
    steerFL: THREE.Group;
    steerFR: THREE.Group;
    /** Rotate on local X to roll. */
    wheels: Record<WheelId, THREE.Object3D>;
    wheelRadius: number;
    /** Where the axles are (z) and half the distance between a pair of wheels (m). */
    axles: {
        front: number;
        rear: number;
        halfTrack: number;
    };
    engine: [number, number, number];
}
/** Clone the car. Geometry and the other materials are shared; the livery ones are replaced by the caller's. */
export declare function cloneCar(template: CarTemplate, materials: Record<string, THREE.Material>): CarInstance;
