/** Commands from players, the log of the ones that counted, and race records. */
import type { RaceSetup } from './types.ts';

/** The engine's own version. Bump it when the same race would come out differently. */
export const ENGINE_VERSION = '0.10.0';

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
  rules: { id: string; version: string };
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
export class CommandQueue {
  private waiting: { at: number; seq: number; command: Command }[] = [];
  private seq = 0;

  /** Returns why a command is no good, or null when it is in the queue. */
  add(raw: Command, nextTick: number, carCount: number): string | null {
    let command: Command;
    try {
      command = JSON.parse(JSON.stringify(raw)) as Command;
    } catch {
      return 'not plain JSON';
    }
    if (typeof command !== 'object' || command === null) return 'not a command';
    if (typeof command.type !== 'string') return 'no type';
    if (!Number.isInteger(command.car) || command.car < -1 || command.car >= carCount) return 'no such car';
    if (command.tick !== undefined && !Number.isInteger(command.tick)) return 'tick must be a whole number';
    this.waiting.push({ at: Math.max(nextTick, command.tick ?? nextTick), seq: this.seq++, command });
    this.waiting.sort((a, b) => a.at - b.at || a.seq - b.seq);
    return null;
  }

  /** Take the commands for a tick, in the order they came in. */
  take(tick: number): Command[] {
    let n = 0;
    while (n < this.waiting.length && this.waiting[n].at <= tick) n++;
    return this.waiting.splice(0, n).map((w) => w.command);
  }
}
