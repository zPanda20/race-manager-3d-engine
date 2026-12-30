/**
 * The ideal racing line for a route, its curvature, a braking-aware speed
 * cap along it, and the list of corners. Computed once per track.
 *
 * Everything is indexed by the route's centreline samples (about 1 m apart),
 * so a car at centreline distance s looks up index path.indexAt(s).
 */
import type { Track } from '../track/track.ts';
import type { TrackPath } from '../track/trackPath.ts';
import type { PathId } from '../track/trackTypes.ts';
import type { SurfaceDef, SurfaceGrip, VehicleDef } from './types.ts';
import { type Slopes } from './slopes.ts';
import { type RunoffWidth } from '../track/runoff.ts';
/** What the lines are worked out for: the car and the surfaces it drives on. */
export interface LineModel {
    vehicle: VehicleDef;
    surfaces: Record<string, SurfaceDef>;
    /** Hills and banking count. See RulesPlugin. */
    slopes?: boolean;
    /** How much of the road the line uses. See RulesPlugin. */
    lines?: LineRules;
    /** Where the barriers stand, for `lines.kerbs`. See RulesPlugin. */
    runoff?: {
        width: RunoffWidth;
    };
}
/**
 * How much of the road the racing line uses. Without it the line keeps a car's
 * centre 1.7 m inside the road's edge everywhere.
 */
export interface LineRules {
    /** Keep the middle of the car this far inside the road's edge (m). Default 1.7. Half the car's width puts its wheels on the edge. */
    edgeMargin?: number;
    /**
     * Let the line run over the kerbs of the lap where there is room beside the road, but not beside a wall. Needs
     * `runoff`, which says where the barriers are; without it every edge is a wall. Branches keep `edgeMargin`.
     */
    kerbs?: {
        /**
         * Where there is a kerb, the middle of the car comes this close to the road's edge (m). Less than half the
         * car's width puts the outer wheels on the kerb. Keep it above minus `runoff.kerb`, or the car counts as off the road.
         */
        margin: number;
        /** A barrier nearer the road's edge than this (m) is a wall: no kerb there. */
        room: number;
    };
    /**
     * Look for the line in finer steps too, which finds the short cuts through tight chicanes: about half a percent
     * of a lap, for twice the time to build the lines (about a second per km).
     */
    fine?: boolean;
    /**
     * A car on its line follows it right to the road's edge. Without this, drivers close on an edge with care, at
     * no more than twice the room left per second: on a line that crosses the road quickly, as into and through a
     * chicane, they turn in late, stay up to a metre short of the apex and of the exit kerb, and lose speed for
     * being off the line. A car that is beside its line, nearer the edge, still takes that care.
     */
    commit?: boolean;
}
/** Keep the line this far from the road edge (m), unless the rules say otherwise. */
export declare const EDGE_MARGIN = 1.7;
export interface Corner {
    /** Centreline distances. */
    entry: number;
    apex: number;
    exit: number;
    /** +1 right-hander, -1 left-hander. */
    dir: number;
    /** Tightest radius on the line (m). */
    radius: number;
}
export interface RacingLine {
    pathId: PathId;
    path: TrackPath;
    /** Ideal lateral offset (m, right of the centreline) per sample. */
    d: Float64Array;
    /** Curvature of the line itself per sample (1/m, + = right). */
    k: Float64Array;
    /** Surface name per sample. */
    surface: string[];
    /** Speed cap per sample (m/s): cornering limit, with braking zones before corners. */
    vCap: Float64Array;
    corners: Corner[];
    /** How far the line moves sideways per metre of route (m/m), per sample. */
    slope: Float64Array;
    /** The road's hills and banking, for rules that want them. */
    slopes: Slopes | null;
}
/** How far past the merge (m) a car from a branch has its own line, before it is on the lap's. */
export declare const REJOIN_LENGTH = 150;
/** Every line on a track. */
export interface TrackLines {
    /** By route. */
    lines: Record<PathId, RacingLine>;
    /** By branch: the lap's line for a car that has just come back from it. Used for REJOIN_LENGTH m past the merge. */
    rejoin: Record<PathId, RacingLine>;
}
/** Work out every line on a track for a dry road. This is the slow part of setting up a race: about half a second per km. */
export declare function buildLines(model: LineModel, track: Track): TrackLines;
/** The same lines with the speeds for another amount of grip. Quick: the lines themselves stay where they are. */
export declare function withGrip(model: LineModel, track: Track, dry: TrackLines, grip: SurfaceGrip): TrackLines;
