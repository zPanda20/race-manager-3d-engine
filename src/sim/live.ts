/** Running races: live, one step at a time, or all at once. And running one again from its record. */
import { ENGINE_VERSION, type Command, type RaceRecord, type RejectedCommand } from './commands.ts';
import { Race, TICK, type RaceContext, type RaceOptions } from './race.ts';
import { BASE_STRIDE, type CarResult, type RaceEvent, type RaceSetup, type RaceTimeline } from './types.ts';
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
export function createRace<X = any, S = any>(ctx: RaceContext, setup: RaceSetup, opts: RaceOptions = {}): Race<X, S> {
  return new Race<X, S>(ctx, setup, opts);
}

/**
 * Move a race on by `dt` seconds: one tick (TICK) or a whole number of them.
 *
 * A command stamped with tick N is applied at the start of tick N, before
 * anything moves; commands for the same tick are applied in the order they came
 * in. One without a tick, or whose tick has passed, goes into the next tick, and
 * the log has the tick it really got. A finished race doesn't move.
 */
export function step(race: Race, commands: readonly Command[] = [], dt: number = TICK): StepResult {
  const ticks = Math.round(dt / TICK);
  if (ticks < 1 || Math.abs(dt / TICK - ticks) > 1e-6) throw new Error(`dt must be a whole number of ticks (${TICK} s each), not ${dt}`);
  const from = race.events.length;
  const rejected: RejectedCommand[] = [];
  for (let i = 0; i < ticks; i++) rejected.push(...race.advance(i === 0 ? commands : []));
  return { tick: race.tick, events: race.events.slice(from), rejected };
}

/** Run a race to its end with no commands and return the recording: simulate everything, then play it back. */
export function simulateRace(ctx: RaceContext, setup: RaceSetup, opts: RaceOptions = {}): RaceTimeline {
  const race = createRace(ctx, setup, opts);
  while (!race.finished) race.advance([]);
  return race.timeline();
}

/** Floats per car in a frame under these rules. */
export const frameStride = (rules: RulesPlugin): number => BASE_STRIDE + (rules.channels?.length ?? 0);

/** Every car's current state in frame layout (see F). Pass `out` to reuse it. */
export const writeFrame = (race: Race, out?: Float32Array): Float32Array => race.writeFrame(out);

export const raceResults = (race: Race): CarResult[] => race.results();

/** A race's seed, setup and command log: all it takes to run it again. Plain JSON, and small. */
export function raceRecord(race: Race): RaceRecord {
  return JSON.parse(
    JSON.stringify({
      engine: ENGINE_VERSION,
      rules: { id: race.rules.id, version: race.rules.version },
      trackId: race.track.def.id,
      setup: race.setup,
      commands: race.log,
      ticks: race.tick,
    }),
  ) as RaceRecord;
}

/**
 * Run a recorded race again, bit for bit, up to where the record was made. The
 * race that comes back can carry on from there, so this is also how a server
 * picks up a race after a restart.
 */
export function replayRace<X = any, S = any>(ctx: RaceContext, record: RaceRecord, opts: RaceOptions = {}): Race<X, S> {
  const { rules, track } = ctx;
  const was = `${record.trackId}, ${record.rules.id} ${record.rules.version}, engine ${record.engine}`;
  const is = `${track.def.id}, ${rules.id} ${rules.version}, engine ${ENGINE_VERSION}`;
  if (was !== is) throw new Error(`this record is for ${was}; this is ${is}`);
  const race = createRace<X, S>(ctx, record.setup, opts);
  let next = 0;
  while (race.tick < record.ticks && !race.finished) {
    const now: Command[] = [];
    while (next < record.commands.length && record.commands[next].tick === race.tick + 1) now.push(record.commands[next++]);
    const refused = race.advance(now);
    if (refused.length) throw new Error(`tick ${race.tick}: a command from the record was refused (${refused[0].reason})`);
  }
  return race;
}

/**
 * A fingerprint of a race's whole state. Two machines that agree on it are
 * running the same race; compare it now and then to catch a difference early.
 */
export function raceChecksum(race: Race): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x1b873593;
  const buf = new DataView(new ArrayBuffer(8));
  const mix = (v: number) => {
    buf.setFloat64(0, v);
    for (const w of [buf.getUint32(0), buf.getUint32(4)]) {
      h1 = Math.imul(h1 ^ w, 0x01000193);
      h1 ^= h1 >>> 15;
      h2 = Math.imul(h2 ^ w, 0x85ebca6b);
      h2 ^= h2 >>> 13;
    }
  };
  const text = (s: string) => {
    for (let i = 0; i < s.length; i++) mix(s.charCodeAt(i));
  };
  mix(race.tick);
  mix(race.rng.state());
  for (const c of race.cars) {
    for (const v of [c.x, c.z, c.yaw, c.vx, c.vz, c.yawRate, c.s, c.d, c.v, c.lap, c.damage, c.penalty, c.progress, c.drift]) mix(v);
    if (race.rules.fuel) mix(c.fuel);
    if (race.rules.tow) mix(c.tow);
    text(`${c.path}/${c.state}/${JSON.stringify(c.ext)}`);
  }
  text(JSON.stringify(race.state) ?? '');
  return (h1 >>> 0).toString(16).padStart(8, '0') + (h2 >>> 0).toString(16).padStart(8, '0');
}
