import { type Rng } from '../math/rng.ts';
import { type Track } from '../track/track.ts';
import type { TrackPath } from '../track/trackPath.ts';
import type { PathId } from '../track/trackTypes.ts';
import type { Car } from './car.ts';
import { type Command, type LoggedCommand, type RejectedCommand } from './commands.ts';
import { type LineBook, type RacingLine, type TrackLines } from './racingLine.ts';
import { type RulesPlugin } from './rules.ts';
import { type CarResult, type RaceEvent, type RaceSetup, type RaceTimeline, type SlipFactors, type SurfaceGrip, type TimelineInfo } from './types.ts';
/** Simulation ticks per second, and the length of one (s). */
export declare const TICK_RATE = 60;
export declare const TICK: number;
/** A frame is made every this many ticks (30 Hz). */
export declare const FRAME_TICKS = 2;
/** A track made ready for racing under some rules. Any number of races can share one, at the same time or in turn. */
export interface RaceContext extends TrackLines {
    track: Track;
    rules: RulesPlugin;
    /** The same lines with the speeds for less grip, worked out when a race first needs them. */
    slower: Map<string, TrackLines>;
}
export interface RaceOptions {
    /**
     * 'all' (the default) keeps every frame, for a timeline. 'latest' only keeps
     * the poses up to date for writeFrame(), for a server that streams them.
     * 'none' leaves the visual side out, for running many races for their results.
     * The race itself is the same with all three.
     */
    frames?: 'all' | 'latest' | 'none';
}
/** Racing lines are the slow part of setup (about half a second per km): build a context once per track and rules, and reuse it. Or give it a `book` with the lines worked out before. */
export declare function createRaceContext<X, S>(track: Track, rules: RulesPlugin<X, S>, book?: LineBook): RaceContext;
/** Two cars that have just touched, hard enough to matter. */
export interface ContactInfo<X = any> {
    hitter: Car<X>;
    victim: Car<X>;
    /** How fast they came together (m/s). */
    closing: number;
    /** Where the victim was hit. */
    kind: 'rear' | 'front' | 'side';
    /** On the rear quarter: the kind of hit that spins a car. */
    punt: boolean;
    /** How far across the victim the hit was (m, + = its right). */
    across: number;
}
/** A car has hit the barrier beside the lap. */
export interface BarrierInfo {
    /** How fast it was going into it (m/s), square on. */
    speed: number;
    /** Where on the car: metres in front of its centre, and to its right. */
    along: number;
    across: number;
    /** The kind of barrier, a name in `runoff.barriers`. Null: a plain wall. */
    kind: string | null;
}
/**
 * A race in progress. Make one with createRace() and move it on with step().
 * Rules get it in every hook; the public methods are for them.
 */
export declare class Race<X = any, S = any> {
    readonly ctx: RaceContext;
    readonly track: Track;
    readonly rules: RulesPlugin<X, S>;
    readonly setup: RaceSetup;
    /** The race's only source of random numbers. */
    readonly rng: Rng;
    /** In entry order. */
    readonly cars: Car<X>[];
    /** The rules' own state. */
    state: S;
    /** How strongly lost grip counts. Rules may replace it when the weather turns. */
    slip: SlipFactors;
    /** Race time (s) and ticks run so far. Lights out is at `startTime`. */
    t: number;
    tick: number;
    /** Everyone is home (or out) and the last few seconds have run. */
    finished: boolean;
    readonly startTime: number;
    /** The commands that were applied, in order. */
    readonly log: LoggedCommand[];
    readonly events: RaceEvent[];
    /** Car indices from first to last. */
    order: number[];
    readonly lapLength: number;
    private readonly phys;
    private readonly queue;
    private readonly show;
    private readonly kept;
    private readonly ways;
    /** Where the lap's barriers stand, for rules with run-off. */
    private readonly barriers;
    /** What they are made of, where the rules say. */
    private readonly kinds;
    private readonly kindDefs;
    /** Huge crashes have random numbers of their own, so a race without one is not changed by the chance of one. */
    private readonly crashRng;
    /** The shares of the race distance from which a huge crash is due, the next one first. */
    private readonly crashesDue;
    /** Since when the next one has been due (race time, -1: it isn't), and how far the leader had come then. */
    private crashDueT;
    private crashDueAt;
    /** How many huge crashes there have been (a chain of wrecks counts once). */
    bigCrashes: number;
    private readonly firstReach;
    private bestLap;
    private doneAt;
    private pendingPasses;
    /** Confirmed order per pair (key lo*64+hi): true if the lower index is ahead. */
    private pairAhead;
    private contactCooldown;
    private leaderIdx;
    private leadCandidate;
    private leadSince;
    private readonly aim;
    constructor(ctx: RaceContext, setup: RaceSetup, opts?: RaceOptions);
    /** Give back the physics engine's memory. A race that runs to its end does this by itself. */
    dispose(): void;
    private disposed;
    /** Run one tick. Use step(), which wraps this. */
    advance(commands: readonly Command[]): RejectedCommand[];
    private lightsOut;
    /**
     * Move every car by its commanded velocity. Cars close to another car go
     * through Rapier (which resolves contact); the rest are integrated here,
     * the same way Rapier would, which is much cheaper.
     */
    private physicsStep;
    /** Is one car on a bridge and the other on the road below it? */
    apart(a: Car, b: Car): boolean;
    private command;
    private ghost;
    /** The racing line it is on now. */
    line(c: Car): RacingLine;
    /** The route it is on. */
    pathOf(c: Car): TrackPath;
    /** The route's centreline at s, running on straight past the end of an open route. */
    private routeSample;
    private scratch;
    /** Off the lap, on a branch. */
    onBranch(c: Car): boolean;
    /** Still in the race: not finished, not out. */
    racing(c: Car): boolean;
    /** The surface under it, or at sample `i` of its line. */
    surface(c: Car, i?: number): string;
    private surfaceDef;
    /** Driving through a ford. */
    private inWater;
    /** Pace multiplier from damage and failures. */
    healthFactor(c: Car): number;
    /** With `fuel` rules: the share of its speed a car keeps here with the fuel it carries. 1 where it is flat out anyway. */
    private fuelPace;
    /** With `tow` rules: the car's tow from the cars ahead, and its target speed with it. */
    private towed;
    /** Free-running target speed at the car's place: the line's cap and the driver's pace. */
    baseSpeed(c: Car): number;
    /** On progressive banking: how much faster or slower than on the line the car's own part of the road lets it corner. 1 on the line. */
    private laneFactor;
    private decide;
    /** Will a car come past this place on the lap within `seconds`? */
    private trafficDue;
    private chooseSide;
    /** Distance to a branch's split along the lap (m). */
    private toSplit;
    private mayTake;
    /** Does it mean to take this branch this lap? */
    private plans;
    /**
     * Send a car down a branch this lap, or (null) keep it on the lap. For rules
     * that let players change their mind after `takeBranch` was asked. `instead`:
     * only drop the plan if it was for this branch.
     */
    planBranch(c: Car, id: PathId | null, instead?: PathId): void;
    /** The speed from which a car can brake to `end` (m/s) in this distance (m). For stops and speed limits. */
    brakingSpeed(c: Car, distance: number, end?: number): number;
    /** Change the grip a car finds (new tyres, rain). Quick for a grip used before; avoid new values every tick: use `drive` for gradual wear. */
    setGrip(c: Car, grip: SurfaceGrip): void;
    /** Set this step's body velocity from the car's state. */
    private control;
    /**
     * The drift angle the car is aiming for: a little in fast corners (more on
     * the dirt), and a proper slide with the tail out through tight ones, most of
     * all hairpins. It starts before the turn-in, so the car is already rotating
     * when it gets there. Less with a car alongside.
     */
    private driftTarget;
    /** The extra angle of a snap, and the speed it scrubs off. */
    private snap;
    private controlSpin;
    private controlRecover;
    private controlRetired;
    /** Send a car into a spin, turning at `rate` (rad/s, + = nose left). Add the event yourself. */
    startSpin(c: Car, rate: number): void;
    /**
     * The driver misses the corner and goes `metres` past the road's edge on that
     * side (+1 right, -1 left) before coming back. Needs `runoff` rules; without
     * them the car runs along the edge. Add the event yourself.
     */
    runWide(c: Car, dir: number, metres: number, speedLoss?: number): void;
    /** From the lap's centreline to the barrier beside the car (m). */
    private barrierAt;
    /** What the barrier beside the car is made of, as an index into the kinds. -1: a plain wall. */
    private kindAt;
    /** Is a huge crash due, for a car going this fast? */
    private crashDue;
    /** Once a tick while there are huge crashes to come: is the next one due, and has it waited long enough? */
    private dueCrash;
    /**
     * A huge crash: `c` is a wreck from here on, and the car it tangled with spins or is one too. Rules may call
     * this themselves. Adds the 'crash' event.
     */
    bigCrash(c: Car, other: Car | null, why: 'contact' | 'battle' | 'barrier' | 'failure' | 'chain'): void;
    /** Make a car a wreck, thrown to one side (+1 right, -1 left) at `kick` m/s. */
    private wreck;
    /** A wreck leaves the ground, going up at `vy` m/s and rolling over towards `side`. */
    private launch;
    /**
     * How far a tumbling wreck has to be drawn above its own height, so that no corner of it is under the ground:
     * a car turns about a point on the ground under its middle. Only for the picture.
     */
    private wreckLift;
    private controlWreck;
    private readBack;
    /** The barrier beside the lap, with ground to run off on before it. `p` is the centreline beside the car. */
    private runoff;
    /** How much longer a car caught by a soft barrier stands there (s). */
    private digOut;
    /** How far from the lap's centreline a car's centre can be, on its side, before it is off the road (m): past any paved apron and the kerb. */
    private offRoadAt;
    /** Keep track of whether it is off the lap's road, and report it. `beside`: next to a branch's split or merge, where the two roads are one. */
    private noteOff;
    /** Put a car on a branch. forced: it was shoved there. */
    private enterBranch;
    /**
     * Has a car on the lap been pushed so far into a branch's entrance that it
     * can't get back? Then it has to take it. It is too far when it is a couple of
     * metres past the edge of the lap, or when the roads part before it could move
     * back across.
     */
    private pushedOff;
    /**
     * For a car on the lap beside a branch's split or merge: where it is on the
     * branch's road, and how far past that road's edge (`over`, negative on the
     * road). The two roads are one there, with no barrier between them.
     */
    private branchRoadAt;
    /**
     * Visual-only state, updated when a frame is recorded: ground height,
     * suspension bounce, pitch, roll, the slide angle and front-wheel steer.
     * None of it feeds back into the race.
     */
    private visuals;
    private maybeMistake;
    /** Two cars started touching: work out who hit whom, where and how hard. */
    private contact;
    /** Something breaks. 'retired' parks the car. */
    fail(c: Car, kind: 'puncture' | 'engine' | 'retired'): void;
    /** Add seconds to a car's race time. */
    addPenalty(c: Car, seconds: number, note?: string): void;
    private crossLine;
    private newLapFactor;
    private updateProgress;
    private rank;
    /**
     * In, just out of, or lining up for a branch: position changes now come from
     * the route, not from racing, so they are not overtakes.
     */
    private branching;
    private updateOrder;
    /** Its place now, from 0. */
    positionOf(idx: number): number;
    /** Add an event at this moment. */
    event(type: RaceEvent['type'], cars: number[], value?: number, note?: string): void;
    /** Bring the visual state up to date, and keep a frame if asked to. */
    private record;
    /** Every car's place in a frame, `stride` floats each. Poses are refreshed every FRAME_TICKS ticks. */
    writeFrame(out?: Float32Array): Float32Array;
    get stride(): number;
    /** The results as they stand. Final once `finished`. */
    results(): CarResult[];
    /** What a viewer needs before the first frame. */
    info(): TimelineInfo;
    /** The race so far as a timeline. Needs `frames: 'all'` for the pictures. */
    timeline(): RaceTimeline;
}
