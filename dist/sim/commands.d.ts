/** Commands from players, the log of the ones that counted, and race records. */
import type { RaceSetup } from './types.ts';
/** The engine's own version. Bump it when the same race would come out differently. */
export declare const ENGINE_VERSION = "0.10.0";
/**
 * Something a player tells a car (or the race) to do. Plain JSON. What the types
 * and values mean is up to the rules.
 */
export interface Command {
    /** The tick to apply it in, at its very start. Leave out for the next tick. */
    tick?: number;
    /** Car index (entry order), or -1 for a command to the race itself. */
    car: number;
    type: string;
    value?: unknown;
}
/** A command that was applied, with the tick it was applied in. */
export interface LoggedCommand extends Command {
    tick: number;
}
/** A command that was not applied, and why. */
export interface RejectedCommand {
    command: Command;
    reason: string;
}
/** Everything needed to run a race again and get the same one, bit for bit. Plain JSON. */
export interface RaceRecord {
    engine: string;
    rules: {
        id: string;
        version: string;
    };
    trackId: string;
    setup: RaceSetup;
    /** In the order they were applied. */
    commands: LoggedCommand[];
    /** How many ticks had run when this was made. */
    ticks: number;
}
/**
 * Commands waiting for their tick. Each is copied through JSON when it comes in,
 * so the race uses exactly what the log will hold, whatever the sender does with
 * its object later.
 */
export declare class CommandQueue {
    private waiting;
    private seq;
    /** Returns why a command is no good, or null when it is in the queue. */
    add(raw: Command, nextTick: number, carCount: number): string | null;
    /** Take the commands for a tick, in the order they came in. */
    take(tick: number): Command[];
}
