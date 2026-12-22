/** Running races: live, one step at a time, or all at once. And running one again from its record. */
import { type Command, type RaceRecord, type RejectedCommand } from './commands.ts';
import { Race, type RaceContext, type RaceOptions } from './race.ts';
import { type CarResult, type RaceEvent, type RaceSetup, type RaceTimeline } from './types.ts';
import type { RulesPlugin } from './rules.ts';
export interface StepResult {
    /** Ticks run so far. */
    tick: number;
    /** What happened in this step. */
    events: RaceEvent[];
    /** Commands that were refused in this step. The rest are in `race.log`, or waiting for their tick. */
    rejected: RejectedCommand[];
}
/** Put the cars on the grid. Await initPhysics() (once) before the first race. */
export declare function createRace<X = any, S = any>(ctx: RaceContext, setup: RaceSetup, opts?: RaceOptions): Race<X, S>;
/**
 * Move a race on by `dt` seconds: one tick (TICK) or a whole number of them.
 *
 * A command stamped with tick N is applied at the start of tick N, before
 * anything moves; commands for the same tick are applied in the order they came
 * in. One without a tick, or whose tick has passed, goes into the next tick, and
 * the log has the tick it really got. A finished race doesn't move.
 */
export declare function step(race: Race, commands?: readonly Command[], dt?: number): StepResult;
/** Run a race to its end with no commands and return the recording: simulate everything, then play it back. */
export declare function simulateRace(ctx: RaceContext, setup: RaceSetup, opts?: RaceOptions): RaceTimeline;
/** Floats per car in a frame under these rules. */
export declare const frameStride: (rules: RulesPlugin) => number;
/** Every car's current state in frame layout (see F). Pass `out` to reuse it. */
export declare const writeFrame: (race: Race, out?: Float32Array) => Float32Array;
export declare const raceResults: (race: Race) => CarResult[];
/** A race's seed, setup and command log: all it takes to run it again. Plain JSON, and small. */
export declare function raceRecord(race: Race): RaceRecord;
/**
 * Run a recorded race again, bit for bit, up to where the record was made. The
 * race that comes back can carry on from there, so this is also how a server
 * picks up a race after a restart.
 */
export declare function replayRace<X = any, S = any>(ctx: RaceContext, record: RaceRecord, opts?: RaceOptions): Race<X, S>;
/**
 * A fingerprint of a race's whole state. Two machines that agree on it are
 * running the same race; compare it now and then to catch a difference early.
 */
export declare function raceChecksum(race: Race): string;
