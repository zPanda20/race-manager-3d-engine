/**
 * Keeps playback smooth on slower laptops: when frames take too long for a
 * while, render fewer pixels. The graphics are HTML, so they stay sharp.
 */
import type { WebGLRenderer } from 'three';
export declare class AdaptiveResolution {
    private readonly renderer;
    private sum;
    private n;
    constructor(renderer: WebGLRenderer);
    /** Call with the real time since the last frame (ms). */
    frame(ms: number): void;
}
