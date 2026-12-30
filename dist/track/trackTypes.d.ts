/**
 * Track data format (tracks/<id>.json). Plain data: the simulation
 * and the renderer both read it.
 *
 * Coordinates are metres in plan view: x to the right (east), z down the
 * drawing (south), origin at the start/finish line. Height (y) comes from
 * `elevation`, so the road, the terrain and the simulation all agree on it.
 */
/** The name of a surface. The rules plug-in says how each one drives (SurfaceDef). */
export type SurfaceType = string;
/**
 * The name of a route. `main` is the lap and every track has it. `start` is an
 * optional spur the grid stands on. Any other route is a branch: it leaves the
 * lap and joins it again (a joker, a pit lane).
 */
export type PathId = string;
export interface PathRef {
    path: PathId;
    /** Distance along that path (m). Omitted: the nearest point to this path's end. */
    s?: number;
}
export interface TrackPathDef {
    closed: boolean;
    /** Road width (m). */
    width: number;
    /**
     * Where the road is wider or narrower than that: [distance along the route, width] pairs (m), in order. Between two
     * of them the width changes evenly; on a closed route the last leads round to the first. The centreline stays the middle.
     */
    widths?: [number, number][];
    /** Control points [x, z] (m), about 6 m apart. A Catmull-Rom spline runs through them. */
    points: [number, number][];
    /** Where an open path leaves another path (a branch) ... */
    from?: PathRef;
    /** ... and where it joins one (a branch, start). */
    to?: PathRef;
}
export interface SurfaceRun {
    from: number;
    to: number;
    type: SurfaceType;
}
export interface ElevationDef {
    /** h = h0 + dhdx * x + dhdz * z */
    plane: {
        h0: number;
        dhdx: number;
        dhdz: number;
    };
    /** Smooth bumps (h > 0) or hollows (h < 0): h * exp(-(d / r)^2). */
    bumps: {
        x: number;
        z: number;
        r: number;
        h: number;
    }[];
    /**
     * Road heights (m) along each route (and each of the track's other `roads`), evenly spaced from its start to its end (round to its start again on a
     * closed one). The ground follows them on and beside the road, level from side to side (roadProfile.ts).
     */
    profiles?: Partial<Record<PathId, number[]>>;
    /** Jumps: a ridge across the road. */
    ridges?: RidgeDef[];
    /** Banked corners: the road tilts up towards the outside. */
    banks?: BankDef[];
    /** A bridge that carries the lap over itself. */
    bridge?: BridgeDef;
}
/**
 * A bridge: a straight stretch of the lap that passes over another part of it.
 * The middle of its deck is at (x, z) and it runs along (dirX, dirZ). The road
 * climbs from `base` to `top` (heights, m) over `up` m, is level for `flat` m
 * and comes back down to `base` over `down` m. The ground (`heightAt`) knows
 * nothing of it: that is the land, and the road that goes underneath.
 */
export interface BridgeDef {
    x: number;
    z: number;
    dirX: number;
    dirZ: number;
    up: number;
    flat: number;
    down: number;
    base: number;
    top: number;
}
/**
 * A banked corner. Around the centre (x, z), the ground rises `slope` m per
 * metre outwards from the circle of radius `r` (the road's centreline through
 * the corner), so the centreline keeps its height and the outside edge is
 * higher than the inside. Full slope within `halfWidth` of that circle, fading
 * out over `edge` m beyond. Only between the angles a0 and a1 (radians,
 * atan2(z - cz, x - cx), going from a0 towards increasing angle), easing in and
 * out over `fade` radians at each end.
 */
export interface BankDef {
    x: number;
    z: number;
    r: number;
    slope: number;
    /**
     * Progressive banking: [metres outwards from the circle, slope there on top of `slope`] pairs, from
     * the inside out. It runs evenly from one to the next and stays as it is beyond the first and the last,
     * so the road curves up without a step between its lanes.
     */
    across?: [number, number][];
    halfWidth: number;
    edge: number;
    a0: number;
    a1: number;
    fade: number;
}
/**
 * A ridge across the road (a jump). Along the travel direction (dirX, dirZ)
 * the ground rises over `up` m to the crest at (x, z), `h` m high, then falls
 * back over `down` m (the landing slope). Full height within `halfWidth` of the
 * crest point across the road, fading out over `edge` m beyond that.
 */
export interface RidgeDef {
    x: number;
    z: number;
    dirX: number;
    dirZ: number;
    h: number;
    up: number;
    down: number;
    halfWidth: number;
    edge: number;
}
export interface GridDef {
    path: PathId;
    /** Distance (m) from the end of the grid path (the start line) back to the front row. */
    frontRowGap: number;
    rowSpacing: number;
    perRow: number;
    lateralSpacing: number;
    /** Each column further across the grid sits this much further back (m). */
    stagger: number;
    /** Which side of the grid pole is on (the inside of the first corner). */
    poleSide: 'left' | 'right';
    slots: number;
}
/**
 * A camera placed by hand for the broadcast (see docs/broadcast.md, "Placing
 * cameras by hand"). `s` and `lateral` (m right of the centreline) place it on
 * `path`, `height` is above the ground there, and it points at `aim` on the
 * same path when idle. A kind listed here replaces the broadcast's generated
 * spots of that kind; an empty list means every spot is generated.
 */
export interface CameraDef {
    /** 'corner', 'jump', 'start' or the id of a branch. */
    kind: string;
    path: PathId;
    s: number;
    lateral: number;
    height: number;
    aim?: number;
}
export interface TrackDef {
    id: string;
    name: string;
    notes?: string;
    metresPerDrawingPx?: number;
    paths: {
        main: TrackPathDef;
        start?: TrackPathDef;
        [branch: string]: TrackPathDef | undefined;
    };
    /**
     * Other roads that are there but not raced on, such as the rest of an oval that the lap only uses in part. They are
     * drawn, the ground follows them where `elevation.profiles` gives their heights, and nothing is placed on them.
     * Their names must differ from the routes'.
     */
    roads?: Record<string, TrackPathDef>;
    /** Surface runs per path, by distance. Anything not listed is asphalt. */
    surfaces: Partial<Record<PathId, SurfaceRun[]>>;
    elevation: ElevationDef;
    startLine?: PathRef;
    grid: GridDef;
    /** Jumps, for rules that have them. */
    jumps?: {
        path: PathId;
        s: number;
        note?: string;
    }[];
    /** Where a route runs through shallow water: cars throw up spray there. */
    fords?: {
        path: PathId;
        from: number;
        to: number;
    }[];
    /** Cameras placed by hand for the broadcast (usually empty: the broadcast generates them). */
    cameras?: CameraDef[];
    /** Scenery tags. The engine ignores them. */
    scenery?: {
        type: string;
        [key: string]: unknown;
    }[];
    /** Anything a game's rules need from the track: pit boxes, safety car lines... The engine ignores it. */
    data?: Record<string, unknown>;
}
