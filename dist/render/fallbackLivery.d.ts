import { type LiveryLayout } from './liveryLayout.ts';
/**
 * The fallback livery: a simple two-colour design drawn from a team's colours,
 * so the grid is never blank. It is drawn in template layout and goes through
 * the same projection as a painted livery.
 *
 * Works with a browser CanvasRenderingContext2D or a compatible Node canvas.
 */
export declare function drawFallbackLivery(ctx: CanvasRenderingContext2D, layout: LiveryLayout, primary: string, secondary: string): void;
