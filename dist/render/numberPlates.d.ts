import * as THREE from 'three';
/**
 * Runtime race numbers: one small canvas texture per car, shown on every plate
 * the car's spec lists. One livery can carry any number.
 */
/** Width / height, the same for all plates. */
export declare const PLATE_ASPECT = 1.5;
type Vec3 = readonly [number, number, number];
/** Where a plate goes on the car. Car space: metres, +X the car's left, +Y up, +Z the front. */
export interface PlateSpot {
    name: string;
    center: Vec3;
    /** Which way it faces: outwards from the bodywork. */
    normal: Vec3;
    /** Roughly which way the top of the number points. */
    up: Vec3;
    /** Width (m). The height follows from PLATE_ASPECT. */
    width: number;
}
/** A named plate, 'none', or any CSS hex colour for the plate background. */
export type PlateStyle = 'white' | 'black' | 'yellow' | 'none' | `#${string}`;
export interface NumberStyle {
    /** Number colour, CSS. Defaults depend on the plate. */
    color?: string;
    /** Plate background. 'none' draws the number straight on the livery. */
    plate?: PlateStyle;
}
export declare function drawNumberPlate(ctx: CanvasRenderingContext2D, number: number | string, style?: NumberStyle): void;
export declare class NumberPlates {
    readonly group: THREE.Group<THREE.Object3DEventMap>;
    readonly texture: THREE.CanvasTexture;
    private readonly ctx;
    private readonly material;
    private readonly geometry;
    constructor(spots: readonly PlateSpot[]);
    set(number: number | string, style?: NumberStyle): void;
    dispose(): void;
}
/** Turns a plate drawn facing +Z to its spot, so the number reads left to right for someone looking at it. */
export declare function plateBasis({ normal, up }: Pick<PlateSpot, 'normal' | 'up'>): THREE.Matrix4;
export {};
