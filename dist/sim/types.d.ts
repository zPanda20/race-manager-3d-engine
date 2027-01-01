/** What goes into a race and what comes out of it. Plain data throughout. */
import type { SurfaceType } from '../track/trackTypes.ts';
/** The ratings the engine itself reads (0-100). Rules may ask for more of their own. */
export interface DriverRatings {
    pace: number;
    racecraft: number;
    aggression: number;
    consistency: number;
    starts: number;
    [rating: string]: number;
}
export interface DriverDef {
    id: string;
    team: string;
    name: string;
    /** Three-letter code for the timing tower. */
    code: string;
    number: number;
    ratings: DriverRatings;
}
/** One car in a race. `Calls` is whatever the rules want decided before the start (setup, tyres, plans). */
export interface Entry<Calls = any> {
    driver: DriverDef;
    calls: Calls;
    /** A livery id for this race. The simulation ignores it. */
    livery?: string;
}
/** Everything that decides a race, together with the track, the rules and the command log. Must be plain JSON. */
export interface RaceSetup<Calls = any> {
    seed: number;
    laps: number;
    /** Entries in grid order (pole first). */
    entries: Entry<Calls>[];
    /** The weather at the start. What the names mean is up to the rules. Default 'dry'. */
    weather?: string;
}
/** How a surface drives. Rules give one per surface name their tracks use. */
export interface SurfaceDef {
    /** Cornering grip (g) and braking (m/s²) on fresh tyres in the dry. */
    grip: number;
    brake: number;
    /** Multiplies acceleration. */
    accel: number;
    /** Gravel, ice...: a mistake can become a spin at any grip. */
    loose: boolean;
    /** What to call it in event notes ("wide on the dirt"). Default: its own name. */
    label?: string;
    /** Cars kick up dust here. */
    dust?: boolean;
    /** Drift angle in fast corners at the limit (rad). */
    slide: number;
    /** Multiplies the drift angle in tight corners. */
    tightSlide: number;
    /** Multiplies the chance of a mistake, and of a spin when hit. */
    mistakes: number;
    spins: number;
    /** Multiplies what being outside the racing line costs in a corner. */
    outsideLoss: number;
    /** How often a car tries to pass on the inside (0..1). */
    insidePass: number;
    /** How fast a spinning car slides to a stop (m/s²). */
    spinDrag: number;
}
/** The car every entry drives. */
export interface VehicleDef {
    /** Footprint (m) and mass (kg) of the body other cars hit. */
    length: number;
    width: number;
    mass: number;
    wheelbase: number;
    /** Top speed (m/s) and acceleration from a standstill (m/s²). */
    maxSpeed: number;
    accel: number;
    /** Extra grip from downforce: grip is multiplied by 1 + downforce x speed². 0 for none, about 0.0006 for an open-wheeler. */
    downforce: number;
    /** Distance kept to the car ahead at walking pace, centre to centre (m). */
    followGap: number;
}
/** Racing and incident knobs the engine uses. All chances are 0..1. */
export interface RaceKnobs {
    /** Seconds from the start of the timeline to lights out. */
    startHold: number;
    /** Lap-to-lap variation in pace, for an average driver. */
    lapVariation: number;
    mistakeRate: number;
    mistakeSpeedLoss: number;
    /** Share of mistakes that become a spin where the road is loose or slippery. */
    mistakeSpinShare: number;
    overtakeAttemptPerSecond: number;
    defendChance: number;
    slipstream: number;
    offLinePenaltyInside: number;
    offLinePenaltyOutside: number;
    contactSpeedLoss: number;
    contactMinClosing: number;
    spinChance: number;
    contactPunctureChance: number;
    /** Per car per race chance of a mechanical failure, before damage and aggression. */
    failureRate: number;
    /** Failure chance added per point of damage. */
    damageFailureFactor: number;
    reactionBase: number;
    reactionSpread: number;
    launchSpread: number;
    jumpStartChance: number;
    jumpStartPenalty: number;
    stallChance: number;
    wheelspinChance: number;
    /** Drift angle through tight corners and hairpins (rad). */
    hairpinDrift: number;
}
/** Share of the dry grip a car has on each surface. */
export type SurfaceGrip = Record<SurfaceType, number>;
/** How strongly lost grip counts: each chance is multiplied by 1 + factor x (share of grip lost). */
export interface SlipFactors {
    mistakes: number;
    spins: number;
    wheelspin: number;
    /** Slide angle in fast corners, per surface. */
    drift: SurfaceGrip;
    /** Chance per corner that the tail steps out and has to be caught, for a car with no grip left. 0: never. */
    snaps: number;
}
/** 1 with full grip, more as grip goes. */
export declare const slip: (factor: number, grip: number) => number;
/** Events the engine makes. Rules add their own types. */
export type EngineEventType = 'lights-out'
/** The leader starts a lap; value = the lap. */
 | 'lap'
/** [passer, passed]; value = the place gained. Counted once the pass has held, so `t` is a few seconds before `tick`. */
 | 'overtake'
/** With `runoff` rules. off: left the road. rejoin: back on it; value = seconds off. barrier: hit one; value = speed into it (m/s); note = the kind of barrier, if the rules name kinds. */
 | 'off' | 'rejoin' | 'barrier'
/** note: 'wide', 'wide on the dirt'. */
 | 'mistake'
/** [hitter, hit]; value = closing speed (m/s); note = 'punt' | 'rear' | 'front' | 'side'. */
 | 'contact' | 'fastest-lap'
/** value = place. */
 | 'finish'
/** value = seconds; note = why. */
 | 'penalty'
/** [new leader, old leader]; note = the branch that did it, if one did. */
 | 'lead'
/** [spinner, caused by] (no second car for a solo spin). */
 | 'spin'
/** A huge crash (with `bigCrashes` rules). [wreck, the car it tangled with, if any]; value = its speed (m/s); note = 'contact' | 'battle' | 'barrier' | 'failure' | 'chain'. */
 | 'crash'
/** note = 'puncture' | 'engine' | 'retired'. */
 | 'failure' | 'jump-start' | 'stall';
export interface RaceEvent {
    /** Race time it happened (s). */
    t: number;
    /** The tick it came out of. */
    tick: number;
    type: EngineEventType | (string & {});
    /** Car indices (entry order). */
    cars: number[];
    value?: number;
    note?: string;
}
export interface CarResult {
    car: number;
    position: number;
    finishTime: number | null;
    penalty: number;
    totalTime: number | null;
    /** Laps short of the race distance at the flag (0 for a car on the lead lap). */
    lapsDown: number;
    lapTimes: number[];
    bestLap: number | null;
    gridPosition: number;
    status: 'finished' | 'dnf';
    note?: string;
    /** Whatever the rules add (`result` hook). */
    extra?: Record<string, unknown>;
}
/** What a viewer needs to know about a race before its first frame. Plain JSON. */
export interface TimelineInfo {
    trackId: string;
    rules: string;
    seed: number;
    laps: number;
    weather: string;
    carCount: number;
    /** Seconds between frames, and simulation ticks per frame. */
    frameDt: number;
    frameTicks: number;
    /** Floats per car in a frame: the engine's (see F) and then `channels`. */
    stride: number;
    /** Names of the values the rules add to each car's frame. */
    channels: string[];
    /** Route names, for the `route` value in a frame. */
    routes: string[];
    /** Time of lights out. */
    startTime: number;
    /** Progress marks for gaps: one every `splitStep` m of race distance. */
    splitStep: number;
}
/**
 * A recorded race. `frames` holds `frameCount` frames of `carCount * stride`
 * floats, one every `frameDt` seconds from t = 0.
 */
export interface RaceTimeline extends TimelineInfo {
    frameCount: number;
    frames: Float32Array;
    events: RaceEvent[];
    results: CarResult[];
    /** Time the last car finished. */
    endTime: number;
    /** Per progress mark, the first time any car reached it (-1: nobody has). */
    firstReach: Float32Array;
}
/** Where each value is in a car's part of a frame. */
export declare const F: {
    readonly x: 0;
    readonly y: 1;
    readonly z: 2;
    /** Facing, three.js style: atan2(fx, fz). */
    readonly yaw: 3;
    readonly speed: 4;
    /** Front-wheel steer (rad, positive = left, the car's +X). */
    readonly steer: 5;
    /** Slide angle: facing minus direction of travel (rad, + = nose left). Already included in yaw. */
    readonly slide: 6;
    /** Race distance covered (m). For ordering and gaps. */
    readonly progress: 7;
    /** Laps started (0 on the grid, 1 after crossing the line the first time...). */
    readonly lap: 8;
    readonly flags: 9;
    /** Body pitch, nose up positive (rad). */
    readonly pitch: 10;
    /** Body roll, left side up positive (rad). */
    readonly roll: 11;
    /** Smoke amount 0..1 (damage, engine failure). */
    readonly smoke: 12;
    /** Index into `routes`. */
    readonly route: 13;
};
/** Floats per car before the rules' own channels. */
export declare const BASE_STRIDE = 14;
export declare const FLAG: {
    /** On a branch (joker, pit lane) instead of the lap. */
    readonly onBranch: 1;
    /** Has done what the rules ask of it on a branch (joker taken). Set by the rules. */
    readonly branchDone: 2;
    readonly finished: 4;
    readonly mistake: 8;
    readonly airborne: 16;
    readonly puncture: 32;
    readonly spinning: 64;
    readonly retired: 128;
    /** Wheelspin or a big slide where there is no dust: tyre smoke (or spray, in the wet). */
    readonly tyreSmoke: 256;
    /** On a dusty surface. */
    readonly dirt: 512;
    /** Scraping a wall or barrier: sparks. */
    readonly scrape: 1024;
    /** Just landed hard. */
    readonly landed: 2048;
};
/** Rules may use this bit and the ones above it, up to 1 << 23, for flags of their own. */
export declare const RULES_FLAG: number;
