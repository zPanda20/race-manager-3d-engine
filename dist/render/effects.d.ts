/**
 * Pooled particles for the race view: dust on the dirt, tyre smoke, engine
 * smoke, sparks, and water, mud and ice thrown up by the wheels. One THREE.Points draw call; soft round sprites sized in
 * world units. Visual only: the renderer emits them from the timeline as it
 * plays (the randomness here never touches the simulation).
 */
import * as THREE from 'three';
export type ParticleKind = 'dust' | 'tyreSmoke' | 'smoke' | 'spark' | 'splash' | 'spray' | 'mist' | 'mud';
export declare class Effects {
    readonly object: THREE.Points;
    private readonly max;
    private count;
    private px;
    private py;
    private pz;
    private vx;
    private vy;
    private vz;
    private age;
    private life;
    private kind;
    private shade;
    private readonly kindList;
    private geo;
    private material;
    private dustRgb;
    private mudRgb;
    /** Brightness of the dust and smoke, which the scene's lights don't reach. */
    set light(v: number);
    /** Colour of the dust, as a hex string. Wet dirt is a darker shade of it. */
    set dust(hex: string);
    constructor(max?: number);
    /** Match point sizes to the viewport (call on resize / fov change). */
    setViewport(heightPx: number, fovDeg: number): void;
    clear(): void;
    /** Emit `n` particles of a kind at a point, with a base velocity and a random spread. */
    emit(kind: ParticleKind, n: number, x: number, y: number, z: number, vx?: number, vy?: number, vz?: number, spread?: number): void;
    /** Age and move particles by dt (playback seconds), then upload. */
    update(dt: number): void;
    dispose(): void;
}
