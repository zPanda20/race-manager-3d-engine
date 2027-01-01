/** The engine's own version. Bump it when the same race would come out differently. */
export const ENGINE_VERSION = '0.10.0';
/**
 * Commands waiting for their tick. Each is copied through JSON when it comes in,
 * so the race uses exactly what the log will hold, whatever the sender does with
 * its object later.
 */
export class CommandQueue {
    waiting = [];
    seq = 0;
    /** Returns why a command is no good, or null when it is in the queue. */
    add(raw, nextTick, carCount) {
        let command;
        try {
            command = JSON.parse(JSON.stringify(raw));
        }
        catch {
            return 'not plain JSON';
        }
        if (typeof command !== 'object' || command === null)
            return 'not a command';
        if (typeof command.type !== 'string')
            return 'no type';
        if (!Number.isInteger(command.car) || command.car < -1 || command.car >= carCount)
            return 'no such car';
        if (command.tick !== undefined && !Number.isInteger(command.tick))
            return 'tick must be a whole number';
        this.waiting.push({ at: Math.max(nextTick, command.tick ?? nextTick), seq: this.seq++, command });
        this.waiting.sort((a, b) => a.at - b.at || a.seq - b.seq);
        return null;
    }
    /** Take the commands for a tick, in the order they came in. */
    take(tick) {
        let n = 0;
        while (n < this.waiting.length && this.waiting[n].at <= tick)
            n++;
        return this.waiting.splice(0, n).map((w) => w.command);
    }
}
