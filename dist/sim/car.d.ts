/** One car's state during a race. Rules may read all of it; see docs/API.md for what they may change. */
import type { PathId } from '../track/trackTypes.ts';
import type { TrackLines } from './racingLine.ts';
import type { DrivingStyle } from './rules.ts';
import type { Entry, SurfaceGrip } from './types.ts';
/** 'wreck': in a huge crash, out of control until it stops (only with `bigCrashes` rules). Then it is 'retired', and `wrecked`. */
export type CarState = 'drive' | 'spin' | 'recover' | 'wreck' | 'retired';
export interface Car<X = any> {
    /** Entry order, which is grid order. */
    idx: number;
    entry: Entry;
    /** Share of the dry grip its tyres find in this weather, and the lines with speeds to match. */
    grip: SurfaceGrip;
    lines: TrackLines;
    /** The rules' own state for this car. */
    ext: X;
    /** Set by the rules while the car stands still on purpose (a pit stop), so it isn't taken for a jam. */
    parked: boolean;
    state: CarState;
    stateT: number;
    path: PathId;
    /** Distance along that route, and place across it (m, + = right of the centreline). */
    s: number;
    d: number;
    dDot: number;
    v: number;
    lap: number;
    backCross: boolean;
    lapStart: number;
    lapTimes: number[];
    finished: boolean;
    finishTime: number;
    penalty: number;
    /** Laps short of the race distance when it finished. */
    lapsDown: number;
    /** The branch it means to take, and on which lap. */
    branch: PathId | null;
    branchLap: number;
    /** Per branch, the last lap on which it made up its mind. */
    branchDecided: Record<PathId, number>;
    /** When it last went onto or came off a branch. */
    branchChangeT: number;
    /** The branch that was. */
    lastBranch: PathId | null;
    /** On a branch that runs past the start line: the lap has been counted. */
    overLine: boolean;
    reaction: number;
    launch: number;
    jumpStart: boolean;
    stalled: boolean;
    wheelspinT: number;
    /** Pace multiplier per surface. */
    pace: Record<string, number>;
    lapFactor: number;
    /** See CarSetup.aero. */
    aero: number;
    /** With `tow` rules: the share of top speed it gains from the cars ahead right now. Otherwise 0. */
    tow: number;
    /** With `fuel` rules: the fuel on board (kg), which the rules may change, and how thirsty the engine is. */
    fuel: number;
    burn: number;
    /** 0-100. */
    aggr: number;
    /** How much room it leaves others. */
    style: DrivingStyle;
    passSide: number;
    passTarget: number;
    passTimer: number;
    defendSide: number;
    defendTimer: number;
    defendCooldown: number;
    mistakeTimer: number;
    mistakeDir: number;
    mistakeLoss: number;
    /** How far past the road's edge this mistake takes it (m). 0: it stays on the road. Only with `runoff` rules. */
    mistakeWide: number;
    stuckTimer: number;
    /** The car its rules asked it to lean on, even if that one is out of reach. -1: none. */
    leanOn: number;
    damage: number;
    puncture: boolean;
    engine: boolean;
    /** Multiplies the chance of an engine failure or a retirement. */
    engineRisk: number;
    unsettleT: number;
    spinRate: number;
    vT: number;
    dT: number;
    /** Sideways speed that keeps the car on its line as the line crosses the road, and how much of it is in use now. */
    ffT: number;
    ff: number;
    /** Following the line (not passing, lining up for a branch or squeezed). */
    follow: boolean;
    /** Another car is beside it or within a few lengths ahead or behind. */
    company: boolean;
    /** 0..1: how much of ffT is used. Eases in when the car goes back to its line. */
    ffW: number;
    /** Another car is alongside (less room to hang the tail out). */
    boxed: boolean;
    x: number;
    z: number;
    yaw: number;
    yawRate: number;
    vx: number;
    vz: number;
    /** Back on the lap from this branch, still easing onto the lap's line. */
    rejoining: PathId | null;
    /** This step's commanded velocity and yaw rate (set by control). */
    cvx: number;
    cvz: number;
    cw: number;
    ghost: boolean;
    /** Time spent nearly stopped while trying to drive (a jam with other cars). */
    jamT: number;
    /** While > 0 the car passes through other cars and ignores them, to work free of a jam. */
    phaseT: number;
    tx: number;
    tz: number;
    /** Route sample index at s, and the centreline point there (set by readBack). */
    i: number;
    cx: number;
    cz: number;
    /** Drift angle: how far the body points into the corner from its direction of travel (rad, + = nose left). */
    drift: number;
    /** Time left in a snap (s, 0 = none), and its angle (rad, signed like the drift). */
    snapT: number;
    snapAngle: number;
    /** Wobbles on top of the drift (visual only). */
    slide: number;
    steer: number;
    scrapeT: number;
    /** Against a barrier last step (an impact costs speed once; staying on it only scrubs). */
    onWall: boolean;
    /** How far off the lap's road it is, past the kerb (m). 0 on the road. */
    off: number;
    /** When it went off (race time), and whether that has been reported. */
    offSince: number;
    offTold: boolean;
    /** Spun, with `recovery` rules: how long it stands still before it turns round (s). */
    holdT: number;
    /** The direction along the road that this step's velocity was built on. */
    wayX: number;
    wayZ: number;
    /** Off after a spin and looking for a gap in the traffic: for how long (s). -1: not waiting. -2: driving back to the road. */
    waitT: number;
    y: number;
    vy: number;
    air: boolean;
    airT: number;
    pitch: number;
    roll: number;
    comp: number;
    compV: number;
    landedT: number;
    /** It has had one. */
    wrecked: boolean;
    /** When the wreck came to rest (race time). */
    restT: number;
    /** How fast it rolls and pitches while it flies (rad/s), and how far off the ground it is (m). */
    rollRate: number;
    pitchRate: number;
    height: number;
    /** Times it has come down and gone up again. */
    bounces: number;
    progress: number;
    nextSplit: number;
}
