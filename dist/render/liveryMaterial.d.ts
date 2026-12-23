import * as THREE from 'three';
import { type LiveryLayout } from './liveryLayout.ts';
/**
 * Livery projection: an onBeforeCompile patch on MeshStandardMaterial that
 * paints the livery image onto the car using object-space position, picking a
 * template panel per face by its normal (left +X, right -X, top +Y, front +Z,
 * rear -Z). No UVs needed.
 *
 * The livery image's alpha shows through to the material colour, which is the
 * Paint / Paint2 fallback colour, so a partly transparent livery still works.
 */
export interface LiveryUniforms {
    liveryMap: {
        value: THREE.Texture | null;
    };
    liveryOn: {
        value: number;
    };
    /** Higher = harder switch between panels at angled faces. */
    liverySharpness: {
        value: number;
    };
}
/**
 * Make a livery material from one of the car's original materials.
 * The returned material owns its uniforms, so each car can show its own livery
 * while all cars with the same layout share one compiled shader program.
 */
export declare function createLiveryMaterial(source: THREE.MeshStandardMaterial, layout?: LiveryLayout): THREE.MeshStandardMaterial & {
    userData: {
        livery: LiveryUniforms;
    };
};
export declare function setLiveryTexture(mat: THREE.Material, tex: THREE.Texture | null): void;
/** Texture settings for a livery image (PNG or canvas). */
export declare function configureLiveryTexture<T extends THREE.Texture>(tex: T): T;
