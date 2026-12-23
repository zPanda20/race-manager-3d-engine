/**
 * The ground beside the lap and the barriers behind it, for rules that let cars
 * leave the road (`runoff`). The simulation and the renderer both build them
 * from here, so a car stops at the barrier people see.
 */
import type { Track } from './track.ts';
/** Which side of the lap: +1 right of the direction of travel, -1 left. */
export type Side = 1 | -1;
/** How much room there is from the road's edge to the barrier (m) at distance `s` along the lap. Rules decide it. */
export type RunoffWidth = (track: Track, s: number, side: Side) => number;
/** Distance from the lap's centreline to the barrier (m), per centreline sample. Never less than half the road. */
export interface Barriers {
    left: Float64Array;
    right: Float64Array;
}
/**
 * Where the barriers stand. `width` is what the rules would like. There is less
 * where another road is in the way: half the room between two parts of the lap,
 * and none of a branch (the pit lane keeps its own walls). Nor is there any on
 * or under a bridge.
 */
export declare function buildBarriers(track: Track, width: RunoffWidth): Barriers;
/** The same, worked out once per track and width. */
export declare function barriersOf(track: Track, width: RunoffWidth): Barriers;
