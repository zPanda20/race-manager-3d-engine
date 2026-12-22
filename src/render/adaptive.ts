/**
 * Keeps playback smooth on slower laptops: when frames take too long for a
 * while, render fewer pixels. The graphics are HTML, so they stay sharp.
 */
import type { WebGLRenderer } from 'three';

/** Slower than this on average (ms) and the resolution drops: 60 fps has 16.7 ms. */
const SLOW = 20;
const WINDOW = 90;
const STEPS = [2, 1.5, 1.25, 1, 0.8];

export class AdaptiveResolution {
  private sum = 0;
  private n = 0;

  constructor(private readonly renderer: WebGLRenderer) {}

  /** Call with the real time since the last frame (ms). */
  frame(ms: number) {
    // Ignore a hidden tab or a one-off hitch.
    if (ms > 200) return;
    this.sum += ms;
    if (++this.n < WINDOW) return;
    const mean = this.sum / this.n;
    this.sum = 0;
    this.n = 0;
    if (mean < SLOW) return;
    const next = STEPS.find((s) => s < this.renderer.getPixelRatio() - 0.01);
    if (next) this.renderer.setPixelRatio(next);
  }
}
