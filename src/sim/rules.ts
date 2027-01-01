/**
 * What a game plugs into the engine: its car, its surfaces, its knobs and the
 * hooks that make its rules. The engine knows how to race; a plug-in knows what
 * the race is about (jokers and jumps, or pit stops and tyres).
 *
 * Determinism is the plug-in's job too:
 * - draw random numbers from `race.rng` only, never Math.random;
 * - use `dmath` instead of Math.sin, cos, exp, atan2... (they differ per browser);
 * - keep per-car state in `car.ext` and per-race state in `race.state`, as plain
 *   JSON data, and nothing in the plug-in object itself: races share it.
 */
import type { Car } from './car.ts';
import type { Command } from './commands.ts';
import type { BarrierInfo, ContactInfo, Race } from './race.ts';
import type { LineRules } from './racingLine.ts';
import type { Entry, RaceKnobs, RaceSetup, SlipFactors, SurfaceDef, SurfaceGrip, VehicleDef } from './types.ts';
import type { BarrierKindAt, RunoffWidth } from '../track/runoff.ts';
import type { Track } from '../track/track.ts';
import type { Rng } from '../math/rng.ts';

/** How cars use a branch. */
/** See `RaceRules.rolling`. */
export interface RollingRules {
  /** From the car's middle back to its rear axle (m). Default: half the wheelbase. */
  rear?: number;
  /**
   * Cuts a snap to this angle (rad). Leave it out for the full step-out of 20 to 37 degrees. Either way the slide is
   * tail out only, and a wobble after a touch and a mistake's understeer no longer turn the body.
   */
  catch?: number;
  /** How much of its sideways slip carries the car off its line, towards the outside (0 to 1), at no more than 2 m/s. Default 0.3. */
  wide?: number;
}

export interface BranchRules {
  /** Distance before the split at which `takeBranch` is asked, once a lap (m). */
  decideAt: number;
  /** Distance before the split at which a car lines up for it (m). */
  lineUpAt: number;
  /** A car pushed past the edge of the lap at the split ends up on the branch. If false, the edge is a wall there too. */
  catches: boolean;
}

/** Whoever is asked for a car's place in a race: the draw of the start and everything known before it. */
export interface SetupContext {
  track: Track;
  setup: RaceSetup;
  entry: Entry;
  /** Grid place, from 0. */
  index: number;
  rng: Rng;
}

export type DrivingStyle = 'clean' | 'balanced' | 'elbows';

/**
 * Fuel on board. `vehicle.mass` is the car without fuel. A heavy car accelerates less, and corners slower: its
 * tyres carry more, and its downforce (`vehicle.downforce`) is worth less beside its weight. The fuel left is
 * `car.fuel` (kg), which the rules may change (a refuelling stop). An empty tank changes nothing by itself:
 * what happens then is for the rules.
 */
export interface FuelRules {
  /** Fuel at the start (kg), for a car whose `setupCar` gives none. */
  load: number;
  /** Burnt per second at full throttle by a car with `burn` 1 (kg). Nothing while braking; in a tow a car needs less. */
  burn: number;
  /** Grip the tyres lose per share of extra weight. Default 0.1: 10% more weight, 1% less grip. */
  tyres?: number;
  /** Multiplies the whole effect of the weight on pace. Default 1, which is about what physics says. */
  effect?: number;
}

/** See `RulesPlugin.tow`. Only on the lap's straights, between cars on the road. */
export interface TowRules {
  /** Extra top speed right behind a car at full speed, both with `aero` 1. 0.1 is 10%. It is multiplied by both cars' `aero`. */
  strength: number;
  /** How much stronger it is the faster the car ahead goes. 1: half the speed, half the tow. 2: a quarter. A whole number. Default 2. */
  speedPower?: number;
  /** How far behind it reaches (seconds). Default 2. */
  reach?: number;
  /** It fades slowly up to this far behind (seconds, default half of `reach`), where `atKnee` of it is left (default 0.5), and steeply from there on. */
  knee?: number;
  atKnee?: number;
  /** How far to the side it reaches (m). Default 3. */
  width?: number;
  /** How long a car keeps its tow after pulling out to pass (seconds). Default 2.5. This is the slingshot. */
  fade?: number;
}

/** What a plug-in says about a car before the start. */
export interface CarSetup<X = any> {
  /** Pace multiplier per surface, around 1. */
  pace: Record<string, number>;
  /** Share of the dry grip per surface. */
  grip: SurfaceGrip;
  /** 0-100. */
  aggression: number;
  /** How much room the driver leaves others. */
  style: DrivingStyle;
  /** See drawStart(). */
  start: StartDraw;
  /** Multiplies the chance that the engine or the whole car fails, but not that of a puncture. Default 1. */
  engineRisk?: number;
  /**
   * How much downforce, and so drag, this car runs beside the others in the race. Default 1. With `tow` rules,
   * the hole it leaves in the air is this much bigger, and it gains this much more in another car's.
   */
  aero?: number;
  /** With `fuel` rules: the fuel it starts with (kg) and how thirsty its engine is beside the others (default 1; a bigger engine has more). */
  fuel?: { load?: number; burn?: number };
  /** The plug-in's own state for this car. Plain JSON data. */
  ext: X;
}

export interface StartDraw {
  /** Seconds from lights out to moving (negative: a jump start). */
  reaction: number;
  /** Multiplies acceleration off the line. */
  launch: number;
  jumpStart: boolean;
  stalled: boolean;
  wheelspin: boolean;
}

/** What a car is aiming for this tick, before traffic. A plug-in may change it. */
export interface DriveTarget {
  /** Speed (m/s). 0 stops the car. */
  v: number;
  /** Place across the road (m right of the centreline). */
  d: number;
  /** On its racing line. Set it to false when `d` is somewhere else. */
  follow: boolean;
  /** Lean on a car that is alongside. Null at the start of every tick: ask for it each tick it should last. */
  lean: Lean | null;
}

/**
 * Drivers leave a car alongside some room, so they never push. Leaning is pushing on purpose: the car steers for a
 * place `by` metres inside the other one, and the bodies touch and shove. The larger `by` (0.4 to 1.2 is a good range),
 * the harder the touch. The other car gives way slowly, by about 0.6 m/s. It does nothing until the cars are alongside, and the road's edges
 * still count. Both must be driving on the same path. The two don't brake for each other meanwhile, although they are nearly in one lane.
 */
export interface Lean {
  /** Which car, by its place in the entries. */
  car: number;
  by: number;
}

/** The ground beside the lap: cars can leave the road and come back. */
export interface RunoffRules {
  /** What it is made of: a name in `surfaces`. */
  surface: string;
  /** Room between the road's edge and the barrier. See barriersOf(). A function of the plug-in's module, not a new one per race. */
  width: RunoffWidth;
  /**
   * How much of that, from the road's edge outwards, is paved like the road (m): the apron of an oval. A car on it
   * isn't off the road. Default: none.
   */
  paved?: RunoffWidth;
  /** A car's centre can be this far past the road's edge before it counts as off (m). */
  kerb: number;
  /** The fastest a driver goes out there (m/s). A car arriving faster has to slow down first, with the grip there is. */
  speed: number;
  /** Share of mistakes that end off the road, and how far past its edge they go (m, from and to). */
  mistakes: { share: number; from: number; to: number };
  /**
   * What the barrier is made of at a place: a name in `barriers`, or null for a plain wall. Without it every barrier
   * is a plain wall: a car bounces off a little and slides along it. A function of the plug-in's module, like `width`.
   */
  barrier?: BarrierKindAt;
  /** The kinds of barrier that `barrier` names. */
  barriers?: Record<string, BarrierDef>;
}

/**
 * A kind of barrier. A plain wall is `{ bounce: 0.2, scrub: 0.4, drag: 1.5 }`. With a `depth` it is soft, like a
 * wall of tyres: a car sinks into it, is braked hard along it and turned towards it, and has to work its way out.
 */
export interface BarrierDef {
  /** Share of its speed into the barrier that a car comes back with. */
  bounce: number;
  /** At the hit a car loses this share of its speed into the barrier from its speed along it. */
  scrub: number;
  /** While it lies against it (or as deep in it as it goes), it loses this much speed along it every second (m/s²). */
  drag: number;
  /** Soft: how far a car can sink into it (m). Its speed into the barrier is used up on the way. Default 0: hard. */
  depth?: number;
  /**
   * Soft: a driving car that hits it this fast (m/s into it, square on) is caught: it is turned round towards the
   * barrier and stops there. A car that only brushes it more gently is slowed by `scrub` and `drag` and drives on. Default 2.
   */
  catches?: number;
  /** Soft, with `recovery` rules: a caught car stands this much longer before it gets going (s, from and to: the harder the hit, the longer). Default [1.5, 5]. */
  dig?: [number, number];
  /** Multiplies the damage of a hit, in the engine's defaultBarrier(). Default 1. */
  damage?: number;
}

/** A wall of tyres, two rows deep, in front of a barrier. Good numbers to start from. */
export const TYRE_WALL: BarrierDef = { bounce: 0.04, scrub: 4, drag: 26, depth: 0.9, catches: 3.5, dig: [1.5, 5], damage: 0.6 };

/**
 * Huge crashes: rare, at high speed, and the end of a car's race. How many a race has is drawn before the start
 * from a stream of random numbers of its own, so a race that has none is the race it would be without these rules.
 * From some point of the race on, one is due. It then grows out of what happens next between cars going fast
 * enough: a contact, a hit on a barrier, two cars racing nose to tail or side by side; if nothing of the kind
 * comes, something breaks on a car at speed. The car is a wreck: it spins, may fly and roll, hits what is in its
 * way and stays where it stops, until it is taken away. The engine adds a 'crash' event; a safety car is for the rules.
 */
export interface BigCrashRules {
  /** How many a race has on average. 0.1: one race in ten. */
  perRace: number;
  /** Only cars going at least this fast have one (m/s). */
  minSpeed: number;
  /** Share of wrecks that leave the ground at once. The others may still do so when they hit something. Default 0.4. */
  fly?: number;
  /** Share of cars running into a wreck at speed that become one too. Default 0.5. */
  chain?: number;
  /** A wreck is in the way where it stopped for this long (s). Then cars pass through it and it is pulled to the barrier. Default 20. */
  clear?: number;
}

/** How a car gets going again after a spin. */
export interface RecoveryRules {
  /** It stands still for this long first (s, from and to). */
  pause: [number, number];
  /** Then it turns round, this quickly (rad/s) and at this speed (m/s). */
  turnRate: number;
  turnSpeed: number;
  /** Off the road, it waits until nobody is due within this time (s), driving this slowly (m/s), for this long at most (s). */
  gap: number;
  waitSpeed: number;
  maxWait: number;
  /** Then it drives back to the road, no faster than this (m/s). */
  returnSpeed: number;
}

/**
 * The plug-in interface. Only the first group is required. `X` is the type of
 * `car.ext` and `S` of `race.state`.
 *
 * In a tick the hooks run in this order: `command` (for each command stamped
 * with this tick), `beforeTick`, `failures` (once a second), then per car
 * `canTakeBranch`/`takeBranch`, `drive` and `mayPass`; then per car, once it has
 * moved, `onBranchIn`/`onBranchOut`, `onLap`/`onFinish`, `onBarrier` and `afterMove`; then
 * `onContact` for each new contact, and `afterTick`.
 */
export interface RulesPlugin<X = any, S = any> {
  /** Goes into race records with `version`. Change `version` when the same race would come out differently. */
  id: string;
  version: string;
  vehicle: VehicleDef;
  /** One per surface name used by the tracks. 'asphalt' is always needed. */
  surfaces: Record<string, SurfaceDef>;
  /**
   * Hills and banking change speed and grip: climbs slow the car, descents pull
   * it on, banking helps or hurts in a bend, and cars are light over a crest and
   * pressed down in a dip. Default false: they are only seen. Not made for tracks
   * with jumps (ridges), whose take-off the rules handle themselves.
   */
  slopes?: boolean;
  /**
   * How much of the road the racing lines use: how near the edge they go, and whether they run over the kerbs.
   * Default: 1.7 m inside the edge everywhere. It changes every line, so every race: a new `version`.
   */
  lines?: LineRules;
  /**
   * Cars that roll on their tyres: the body follows its rear axle, and a slide moves the car. Without it the body
   * turns about its middle and every slide is an angle on a car that keeps its line, as a rallycross car's are.
   * It changes where cars point and so when they touch: a new `version`.
   */
  rolling?: RollingRules;
  /** Fuel that weighs the car down and burns off. Without it, cars weigh the same all race. */
  fuel?: FuelRules;
  /**
   * The tow: the hole a car leaves in the air, which the car behind uses to slingshot past. Without it there is
   * only `knobs.slipstream`, a fixed gain 4 to 22 m behind a car. Set that knob to 0 when you use this.
   */
  tow?: TowRules;
  /** Let cars leave the lap's road. Without it, the road's edges are walls. Branches always keep theirs. */
  runoff?: RunoffRules;
  /** Rare huge crashes at high speed. Without it there are none. */
  bigCrashes?: BigCrashRules;
  /** Spins that end at a standstill and take time to recover from. Without it, cars turn round and go quickly. */
  recovery?: RecoveryRules;
  knobs: RaceKnobs;
  setupCar(ctx: SetupContext): CarSetup<X>;

  /** Branches of the track these rules use, by route id. Others are never taken. */
  branches?: Record<string, BranchRules>;
  /** Names of extra values per car in every frame, for the screen (tyre wear, mode...). See `channelValues`. */
  channels?: string[];
  /** A usual lap (s). Default 50. Spreads `failureRate` over a race. */
  lapSeconds?: number;
  /** A race is called off after this long per lap (s). Default 120. */
  maxLapSeconds?: number;

  /** Per-race state, kept as `race.state`. Plain JSON data. */
  createState?(ctx: { track: Track; setup: RaceSetup; rng: Rng }): S;
  /** How strongly lost grip counts at the start. Change `race.slip` later if the weather turns. */
  slip?(setup: RaceSetup): SlipFactors;

  // --- Every tick ---
  beforeTick?(race: Race<X, S>, dt: number): void;
  afterTick?(race: Race<X, S>, dt: number): void;
  /**
   * A command from a player. `car` is null for a race-wide one. Return false, or
   * a reason, to refuse it; anything else accepts it and puts it in the log.
   */
  command?(race: Race<X, S>, car: Car<X> | null, command: Command): boolean | string | void;
  /** Change what a car aims for: pace, a speed limit, a stop. */
  drive?(race: Race<X, S>, car: Car<X>, target: DriveTarget): void;
  /** May this car try to pass that one now? (Not behind a safety car.) */
  mayPass?(race: Race<X, S>, car: Car<X>, other: Car<X>): boolean;
  /** The car has moved. Vertical motion goes here (jumps). `dt` is 0 once, on the grid. */
  afterMove?(race: Race<X, S>, car: Car<X>, dt: number): void;

  // --- Branches ---
  /** May the car still use this branch? Default: yes. */
  canTakeBranch?(race: Race<X, S>, car: Car<X>, branch: string): boolean;
  /** Take it this lap? Asked once a lap, `decideAt` m before the split. Default: no. */
  takeBranch?(race: Race<X, S>, car: Car<X>, branch: string): boolean;
  /** `forced`: it was pushed there. */
  onBranchIn?(race: Race<X, S>, car: Car<X>, branch: string, forced: boolean): void;
  onBranchOut?(race: Race<X, S>, car: Car<X>, branch: string): void;

  // --- Laps ---
  /** A lap is done (not the last one). `car.lap` is already the next. */
  onLap?(race: Race<X, S>, car: Car<X>, lapTime: number): void;
  /** Crossing the line: is this car's race over? Default: once it has done every lap. */
  isFinished?(race: Race<X, S>, car: Car<X>): boolean;
  /** The car has finished. Penalties for something left undone go here. */
  onFinish?(race: Race<X, S>, car: Car<X>): void;

  // --- Incidents ---
  /** Instead of the engine's defaultContact(). */
  onContact?(race: Race<X, S>, contact: ContactInfo<X>): void;
  /** With `runoff`: it hit a barrier. Instead of the engine's defaultBarrier(). The barrier has already stopped it going further. */
  onBarrier?(race: Race<X, S>, car: Car<X>, hit: BarrierInfo): void;
  /** Instead of the engine's defaultFailures(). Once a second. */
  failures?(race: Race<X, S>): void;

  // --- Output ---
  /** Extra flags for a car's frame: `branchDone`, or bits from RULES_FLAG up. */
  flags?(race: Race<X, S>, car: Car<X>): number;
  /** One number per name in `channels`. */
  channelValues?(race: Race<X, S>, car: Car<X>): number[];
  /** Goes into the car's result as `extra`. */
  result?(race: Race<X, S>, car: Car<X>): Record<string, unknown>;
}

/** Slip factors that suit most rules: twice the mistakes with no grip left, and so on. */
export function defaultSlip(surfaces: Record<string, SurfaceDef>): SlipFactors {
  return { mistakes: 2, spins: 1.5, wheelspin: 3, drift: Object.fromEntries(Object.keys(surfaces).map((s) => [s, 2])), snaps: 0 };
}

/**
 * Draw a standing start from a driver's `starts` rating and how hard they go for
 * it. Always draws the same number of random numbers, so the stream stays in step.
 *
 * @param slippery multiplies the chance of wheelspin
 */
export function drawStart(knobs: RaceKnobs, rng: Rng, starts: number, launchCall: 'safe' | 'normal' | 'big' = 'normal', slippery = 1): StartDraw {
  const u1 = rng();
  const u2 = rng();
  const u3 = rng();
  const u4 = rng();
  const u5 = rng();
  const u6 = rng();
  const call = launchCall;
  const startSkill = 1 - starts / 100;
  let reaction =
    knobs.reactionBase + startSkill * knobs.reactionSpread + u1 * knobs.reactionSpread * 0.6 + (call === 'big' ? -0.04 : call === 'safe' ? 0.05 : 0);
  let launch = 1 - knobs.launchSpread * startSkill - u2 * knobs.launchSpread * 0.5 + (call === 'big' ? 0.04 : call === 'safe' ? -0.04 : 0);
  const jumpStart = u3 < knobs.jumpStartChance * (call === 'big' ? 2.5 : call === 'safe' ? 0.3 : 1) * (0.5 + startSkill * 2);
  const stalled = !jumpStart && u4 < knobs.stallChance * (call === 'big' ? 1.5 : call === 'safe' ? 0.6 : 1) * (0.5 + startSkill * 2.5);
  const wheelspin = !stalled && u5 < knobs.wheelspinChance * slippery * (call === 'big' ? 2 : call === 'safe' ? 0.35 : 1) * (0.5 + startSkill * 2);
  if (jumpStart) reaction = -0.08 - u6 * 0.15;
  if (stalled) reaction += 1.2 + u6 * 1.6;
  if (wheelspin) launch *= 0.72;
  return { reaction, launch, jumpStart, stalled, wheelspin };
}
