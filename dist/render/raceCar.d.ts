import * as THREE from 'three';
import { type CarInstance, type CarTemplate } from './carModel.ts';
import type { LiveryLayout } from './liveryLayout.ts';
import { NumberPlates, type NumberStyle } from './numberPlates.ts';
/** What a car wears. */
export interface Livery {
    /** URL of an image painted on the template. Without one, a design is drawn from the two colours. */
    image?: string | null;
    /** Team colours: the generated design, and whatever shows through a transparent part of the image. */
    paint: string;
    paint2: string;
    number?: NumberStyle;
}
/** One car on the grid: shared geometry, its own livery materials and number plates. */
export declare class RaceCar {
    private readonly template;
    readonly car: CarInstance;
    readonly plates: NumberPlates;
    private readonly materials;
    private numberValue;
    private numberStyle;
    constructor(template: CarTemplate);
    get object(): THREE.Group;
    /** Turn the front wheels (rad, positive = left). */
    steer(angle: number): void;
    setColours(paint: string, paint2: string): void;
    setLiveryTexture(tex: THREE.Texture | null): void;
    /** Put a livery on. An image that won't load gives the generated design and a warning. */
    applyLivery(l: Livery): Promise<void>;
    setNumber(n: number | string, style?: NumberStyle): void;
    dispose(): void;
}
/** The texture for a livery. Each image and each generated design is made once and shared. */
export declare function liveryTexture(l: Livery, layout: LiveryLayout): Promise<THREE.Texture>;
