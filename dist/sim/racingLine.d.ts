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
/** What the lines are worked out for: the car and the surfaces it drives on. */
export interface LineModel {
    vehicle: VehicleDef;
    surfaces: Record<string, SurfaceDef>;
    /** Hills and banking count. See RulesPlugin. */
    slopes?: boolean;
}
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
